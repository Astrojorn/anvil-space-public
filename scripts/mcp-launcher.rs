use std::io;
use std::process::{Command, ExitCode, Stdio};

fn launch() -> io::Result<ExitCode> {
    let mut home = std::env::current_exe()?;
    home.pop();
    let pointer = std::fs::read_to_string(home.join("current.txt"))?;
    let build = pointer.trim();
    if build.len() != 64 || !build.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid MCP build pointer",
        ));
    }
    let status = Command::new(
        home.join("versions")
            .join(build)
            .join("anvil-space-mcp.exe"),
    )
    .args(std::env::args_os().skip(1))
    .stdin(Stdio::inherit())
    .stdout(Stdio::inherit())
    .stderr(Stdio::inherit())
    .status()?;
    Ok(ExitCode::from(
        u8::try_from(status.code().unwrap_or(1)).unwrap_or(1),
    ))
}

fn main() -> ExitCode {
    launch().unwrap_or_else(|error| {
        eprintln!("Anvil Space MCP launcher: {error}");
        ExitCode::FAILURE
    })
}
