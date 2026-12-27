#[path = "../src/offline.rs"]
mod offline;
use tela_core::{
    spell::{packs, SpellSet},
    Workspace,
};

#[test]
fn offline_desktop() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("no-install-dir");
    let ws = Workspace::open(tmp.path().join("ws")).unwrap();
    offline::register().unwrap();
    let packs = packs::installed(&dir).unwrap();
    assert_eq!(packs.len(), 5);
    let notices = include_str!("../../ui/dictionary-notices.txt");
    for pack in &packs {
        let meta = pack.pacote.as_ref().unwrap();
        assert!(notices.contains(&format!("{}-{}", meta.id, meta.versao)));
        assert!(notices.contains(&meta.origem));
        assert!(notices.contains(&meta.licenca));
    }
    for (id, word) in [
        ("pt-BR", "corações"),
        ("en-US", "children"),
        ("es-ES", "árboles"),
        ("fr-FR", "élèves"),
        ("ru-RU", "книги"),
    ] {
        assert!(packs.iter().any(|p| p.id == id && p.bundled));
        let spell = SpellSet::load(ws.clone(), &dir, &[id]).unwrap();
        assert_eq!(
            spell.check_words(&[word.into(), "zzzxxyy".into()]),
            ["zzzxxyy"]
        );
    }
    assert!(!dir.exists());
    std::fs::create_dir_all(dir.join("en-US")).unwrap();
    for ext in ["aff", "dic"] {
        std::fs::write(dir.join(format!("en-US/en-US.{ext}")), b"").unwrap();
    }
    assert!(packs::installed(&dir)
        .unwrap()
        .iter()
        .any(|p| p.id == "en-US" && !p.bundled));
    assert!(SpellSet::load(ws, &dir, &["en-US"]).is_err());
}
