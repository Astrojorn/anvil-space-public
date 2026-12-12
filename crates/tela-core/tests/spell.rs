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
