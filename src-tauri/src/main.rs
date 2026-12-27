// Evita a janela de console extra no Windows em release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod offline;
mod spell_limits;

fn main() -> std::io::Result<()> {
    #[cfg(target_os = "linux")]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--mcp")) {
        // Run the bundled server without initializing GTK, even without a display.
        use std::os::unix::process::CommandExt;
        let server = std::env::current_exe()?.with_file_name("anvil-space-mcp");
        return Err(std::process::Command::new(server)
            .args(std::env::args_os().skip(2))
            .exec());
    }
    use tela_core::spell::worker;
    if worker::is_worker() {
        let result =
            spell_limits::Limits::install().and_then(|limits| worker::serve(|| limits.loaded()));
        if let Err(error) = result {
            eprintln!(
                "Spelling worker stopped: {:?} (OS {:?})",
                error.kind(),
                error.raw_os_error()
            );
            std::process::exit(2)
        }
        return Ok(());
    }
    offline::register().map_err(std::io::Error::other)?;
    worker::enable_desktop();
    tela_lib::run();
    Ok(())
}
