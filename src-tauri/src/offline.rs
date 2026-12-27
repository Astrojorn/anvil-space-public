use tela_core::spell::packs;

/// Only the desktop application links the five immutable packs.
pub fn register() -> Result<(), String> {
    packs::register_bundle(
        include_bytes!("../dictionaries/payload.json"),
        &[
            ("pt-BR", include_bytes!("../dictionaries/pt-BR-2.zip")),
            ("en-US", include_bytes!("../dictionaries/en-US-2.zip")),
            ("es-ES", include_bytes!("../dictionaries/es-ES-2.zip")),
            ("fr-FR", include_bytes!("../dictionaries/fr-FR-2.zip")),
            ("ru-RU", include_bytes!("../dictionaries/ru-RU-2.zip")),
        ],
    )
}
