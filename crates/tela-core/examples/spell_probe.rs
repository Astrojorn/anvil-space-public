use std::{path::Path, time::Instant};
use tela_core::{spell::SpellSet, Workspace};
fn main() {
    let tmp = tempfile::tempdir().unwrap();
    for (id, sample) in [
        ("en-US", "houses running children correct speling"),
        ("es-ES", "árboles canción hablando libros caszza"),
        ("fr-FR", "maisons élèves français mangent bonjouur"),
        ("ru-RU", "слова книги русский работа ошиибка"),
        ("pt-BR", "corações ação livros português caszza"),
    ] {
        let t = Instant::now();
        let Ok(s) = SpellSet::load(
            Workspace::open(tmp.path()).unwrap(),
            Path::new("../data"),
            &[id],
        )
        .map_err(|e| eprintln!("{id}: {e}")) else {
            continue;
        };
        assert_eq!(s.active().count(), 1);
        let load = t.elapsed();
        let words: Vec<String> = sample.split_whitespace().map(String::from).collect();
        let t = Instant::now();
        for _ in 0..1000 {
            std::hint::black_box(s.check_words(&words));
        }
        let check = t.elapsed();
        let bad = s.check_words(&words);
        println!("{id} load={load:?} 5000 checks={check:?} bad={bad:?}");
        let t = Instant::now();
        let suggestions = s.suggest(&words[4], 4);
        println!("{id} {suggestions:?} {:?}", t.elapsed());
    }
}
