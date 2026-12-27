use std::path::Path;
use tela_core::{spell::SpellSet, Workspace};

fn fixture() -> &'static Path {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/spell"))
}

#[test]
fn confere_flexoes_acentos_e_ignora_tokens_especiais() {
    let root = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(root.path()).unwrap();
    let spell = SpellSet::load(workspace, fixture(), &["pt-BR", "en-US"]).unwrap();
    let words = [
        "casa",
        "casas",
        "ação",
        "pão",
        "house",
        "cassa",
        "paõ",
        "CPF",
        "ó",
        "https://exemplo.org/errroo",
        "WWW.exemplo.org",
        "abc@exemplo.org",
        "Sala2",
        "#09A7EF",
        "09a7ef",
        "abcdef",
    ]
    .map(String::from);
    assert_eq!(spell.check_words(&words), ["cassa", "paõ"]);
    assert_eq!(spell.active().collect::<Vec<_>>(), ["pt-BR", "en-US"]);
    assert!(spell.suggest("cassa", 5).iter().any(|word| word == "casa"));
    assert_eq!(spell.suggest("cassa", 1).len(), 1);
    assert!(spell.suggest("CPF", 5).is_empty());
}

#[test]
fn salva_dicionario_pessoal_sem_duplicar_e_reabre() {
    let root = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(root.path()).unwrap();
    let mut spell = SpellSet::load(workspace.clone(), fixture(), &["pt-BR"]).unwrap();
    let words = ["Nebulário".to_owned()];
    assert_eq!(spell.check_words(&words), words);
    assert!(spell.add_personal("Nebulário").unwrap());
    assert!(!spell.add_personal("nebulário").unwrap());
    assert!(spell.add_personal("termo\n- injetado").is_err());
    assert!(spell.check_words(&words).is_empty());
    let content = workspace.read_text("dicionario-pessoal.md").unwrap();
    assert!(content.starts_with("---\ntela: 1\n"));
    assert_eq!(content.matches("- Nebulário\n").count(), 1);
    let restored = SpellSet::load(workspace, fixture(), &["pt-BR"]).unwrap();
    assert!(restored.check_words(&words).is_empty());
}

#[test]
fn pacote_ausente_desativa_e_identificador_invalido_e_rejeitado() {
    let root = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(root.path()).unwrap();
    let spell = SpellSet::load(workspace.clone(), fixture(), &["fr-FR"]).unwrap();
    assert_eq!(spell.active().count(), 0);
    assert!(spell.check_words(&["errado".to_owned()]).is_empty());
    assert!(SpellSet::load(workspace, fixture(), &["../pt-BR"]).is_err());
}

#[test]
fn le_acentos_em_um_pacote_hunspell_legado() {
    let root = tempfile::tempdir().unwrap();
    let directory = root.path().join("dicionarios");
    let pack = directory.join("pt-BR");
    std::fs::create_dir_all(&pack).unwrap();
    std::fs::write(pack.join("pt-BR.aff"), b"SET ISO8859-1\n").unwrap();
    std::fs::write(pack.join("pt-BR.dic"), b"1\na\xe7\xe3o\n").unwrap();
    let workspace = Workspace::open(root.path().join("workspace")).unwrap();
    let spell = SpellSet::load(workspace, &directory, &["pt-BR"]).unwrap();
    assert!(spell.check_words(&["ação".to_owned()]).is_empty());
}

#[test]
fn isolated_corruption_and_personal_recovery() {
    let root = tempfile::tempdir().unwrap();
    let w = Workspace::open(root.path().join("ws")).unwrap();
    let data = root.path().join("packs");
    let d = data.join("en-US");
    std::fs::create_dir_all(&d).unwrap();
    for ext in ["aff", "dic"] {
        let f = format!("en-US.{ext}");
        std::fs::copy(fixture().join("en-US").join(&f), d.join(&f)).unwrap();
    }
    let bad = data.join("pt-BR");
    std::fs::create_dir_all(&bad).unwrap();
    w.write_text("dicionario-pessoal.md", "truncated").unwrap();
    for (aff, dic) in [
        ("SET fake-codec", "1\nx"),
        ("SET UTF-8", "99999999999999\nx"),
        ("SET UTF-8", "1\nx\0"),
    ] {
        std::fs::write(bad.join("pt-BR.aff"), aff).unwrap();
        std::fs::write(bad.join("pt-BR.dic"), dic).unwrap();
        let (mut set, warnings) =
            SpellSet::load_resilient(w.clone(), &data, &["pt-BR", "en-US"]).unwrap();
        assert_eq!(warnings.len(), 2);
        assert_eq!(set.active().collect::<Vec<_>>(), ["en-US"]);
        assert!(set.add_personal("Nebulário").is_err());
        assert_eq!(w.read_text("dicionario-pessoal.md").unwrap(), "truncated");
    }
}
#[test]
fn concurrent_personal() {
    let root = tempfile::tempdir().unwrap();
    let w = Workspace::open(root.path()).unwrap();
    std::thread::scope(|scope| {
        for word in ["Nebulário", "Nevoeiro", "Nebula\u{301}rio", "Porta-voz"] {
            let mut set = SpellSet::load(w.clone(), fixture(), &["pt-BR"]).unwrap();
            scope.spawn(move || set.add_personal(word).unwrap());
        }
    });
    assert_eq!(
        w.read_text("dicionario-pessoal.md")
            .unwrap()
            .matches("\n- ")
            .count(),
        3
    );
}

#[test]
fn partial_word_list_is_not_overwritten() {
    let tmp = tempfile::tempdir().unwrap();
    let ws = Workspace::open(tmp.path()).unwrap();
    let mut set = SpellSet::load(ws.clone(), fixture(), &["pt-BR"]).unwrap();
    set.add_personal("Nebulário").unwrap();
    set.add_personal("Estrelário").unwrap();
    let path = "dicionario-pessoal.md";
    let good = ws.read_text(path).unwrap();
    let short = good.split("- Estrelário").next().unwrap();
    ws.write_text(path, short).unwrap();
    let (mut recovered, warnings) =
        SpellSet::load_resilient(ws.clone(), fixture(), &["pt-BR"]).unwrap();
    assert_eq!(warnings.len(), 2);
    assert!(recovered.check_words(&["Nebulário".into()]).is_empty());
    assert!(recovered.add_personal("Outra").is_err());
    assert_eq!(ws.read_text(path).unwrap(), short);
}

#[test]
fn rejects_oversize_and_invalid_rule_files_without_losing_other_languages() {
    let root = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(root.path().join("workspace")).unwrap();
    let packs = root.path().join("packs");
    let bad = packs.join("pt-BR");
    std::fs::create_dir_all(&bad).unwrap();
    std::fs::create_dir_all(packs.join("en-US")).unwrap();
    for ext in ["dic", "aff"] {
        let name = format!("en-US/en-US.{ext}");
        std::fs::copy(fixture().join(&name), packs.join(&name)).unwrap();
    }
    let aff = bad.join("pt-BR.aff");
    let dic = bad.join("pt-BR.dic");
    let check = || {
        let (set, warnings) =
            SpellSet::load_resilient(workspace.clone(), &packs, &["pt-BR", "en-US"]).unwrap();
        assert_eq!(warnings.len(), 1);
        assert_eq!(set.active().collect::<Vec<_>>(), ["en-US"]);
        assert!(set.check_words(&["house".into()]).is_empty());
    };
    std::fs::write(&dic, "1\ncasa\n").unwrap();
    for rules in [
        "SET UTF-8\nPFX A Y 999999999\n",
        "SET UTF-8\nSFX A Y invalid\n",
    ] {
        std::fs::write(&aff, rules).unwrap();
        check();
    }
    std::fs::File::create(&aff)
        .unwrap()
        .set_len((4 << 20) + 1)
        .unwrap();
    check();
    std::fs::write(&aff, "SET UTF-8\n").unwrap();
    std::fs::File::create(&dic)
        .unwrap()
        .set_len((32 << 20) + 1)
        .unwrap();
    check();
    std::fs::write(&dic, b"1\n\xff\n").unwrap();
    check();
    std::fs::write(&dic, format!("1\n{}\n", "a".repeat(8193))).unwrap();
    check();
}

#[test]
fn personal_recovery_rejects_two_damaged_copies() {
    let root = tempfile::tempdir().unwrap();
    let ws = Workspace::open(root.path()).unwrap();
    let mut set = SpellSet::load(ws.clone(), fixture(), &["pt-BR"]).unwrap();
    set.add_personal("Nebulário").unwrap();
    set.add_personal("Estrelário").unwrap();
    let paths = ["dicionario-pessoal.md", ".tela/dicionario-pessoal.bak"];
    for path in paths {
        ws.write_text(path, "broken").unwrap();
    }
    let (mut recovered, warnings) =
        SpellSet::load_resilient(ws.clone(), fixture(), &["pt-BR"]).unwrap();
    assert!(!warnings.is_empty());
    assert!(recovered.add_personal("Outra").is_err());
    assert!(recovered.check_words(&["casa".into()]).is_empty());
    for path in paths {
        assert_eq!(ws.read_text(path).unwrap(), "broken");
    }
}
