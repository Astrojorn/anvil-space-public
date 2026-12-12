use std::{env, io, path::PathBuf, process::ExitCode};

fn run() -> Result<(), String> {
    let mut workspace = None;
    let mut exchange = None;
    let mut write = false;
    let mut args = env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--workspace") => {
                workspace = Some(PathBuf::from(
                    args.next().ok_or("--workspace exige uma pasta.")?,
                ))
            }
            Some("--exchange") => {
                exchange = Some(PathBuf::from(
                    args.next().ok_or("--exchange exige uma pasta.")?,
                ))
            }
            Some("--write") => write = true,
            Some("--help") => {
                eprintln!("anvil-space-mcp --workspace <pasta> [--write] [--exchange <pasta>]");
                return Ok(());
            }
            _ => return Err("Argumento desconhecido. Consulte --help.".into()),
        }
    }
    let root = workspace.ok_or("Informe --workspace <pasta>.")?;
    let mut server = tela_core::mcp::Server::open(&root, write, exchange.as_deref())?;
    server
        .serve(
            io::stdin().lock(),
            io::stdout().lock(),
            env!("CARGO_PKG_VERSION"),
        )
        .map_err(|error| error.to_string())
}

fn main() -> ExitCode {
    if let Err(error) = run() {
        eprintln!("Anvil Space MCP: {error}");
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
