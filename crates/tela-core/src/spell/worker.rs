//! Private stdin/stdout protocol. One engine per active dictionary, no listener or workspace access.
use super::{invalid_pack, packs::DictionaryBytes, parse_dictionary, Result};
use serde::{Deserialize, Serialize};
use spellbook::Dictionary;
use std::{
    io::{self, BufReader, Read, Write},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Mutex,
    },
    time::Duration,
};

static DESKTOP: AtomicBool = AtomicBool::new(false);
const ARG: &str = "--anvil-spell-worker";
const MAX_FRAME: usize = 4 << 20;
const DEADLINE: Duration = Duration::from_secs(20);

#[derive(Serialize, Deserialize)]
enum Request {
    Check(Vec<String>),
    Suggest(String),
}
#[derive(Serialize, Deserialize)]
enum Reply {
    Ready,
    Invalid(String),
    Checked(Vec<bool>),
    Suggestions(Vec<String>),
}

fn send(writer: &mut impl Write, bytes: &[u8]) -> io::Result<()> {
    writer.write_all(&(bytes.len() as u32).to_le_bytes())?;
    writer.write_all(bytes)
}
fn receive(reader: &mut impl Read, max: usize) -> io::Result<Vec<u8>> {
    let mut n = [0; 4];
    reader.read_exact(&mut n)?;
    let len = u32::from_le_bytes(n) as usize;
    if len > max {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = vec![0; len];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

pub fn is_worker() -> bool {
    std::env::args_os().nth(1).is_some_and(|arg| arg == ARG)
}
pub fn enable_desktop() {
    DESKTOP.store(true, Ordering::Relaxed);
}

// Called before Tauri initialization, once the OS limits have been installed.
pub fn serve(loaded: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut out = io::stdout().lock();
    let mut reply = |value: Reply| -> io::Result<()> {
        let bytes = serde_json::to_vec(&value)?;
        if bytes.len() > MAX_FRAME {
            return Err(io::ErrorKind::InvalidData.into());
        }
        send(&mut out, &bytes)?;
        out.flush()
    };
    let bytes = DictionaryBytes {
        aff: receive(&mut input, super::AFFIX_LIMIT as usize)?,
        dic: receive(&mut input, super::WORDLIST_LIMIT as usize)?,
    };
    let dictionary = match parse_dictionary(&bytes, "Hunspell") {
        Ok(d) => d,
        Err(e) => return reply(Reply::Invalid(e.to_string().chars().take(240).collect())),
    };
    drop(bytes);
    loaded()?;
    reply(Reply::Ready)?;
    loop {
        let frame = match receive(&mut input, MAX_FRAME) {
            Ok(b) => b,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(e) => return Err(e),
        };
        match serde_json::from_slice(&frame)? {
            Request::Check(words) if words.len() <= 4096 => reply(Reply::Checked(
                words
                    .iter()
                    .map(|word| !super::ignored(word) && dictionary.check(word))
                    .collect(),
            ))?,
            Request::Suggest(word) if word.len() <= 128 => {
                let mut output = Vec::new();
                dictionary.suggest(&word, &mut output);
                output.truncate(40);
                reply(Reply::Suggestions(output))?
            }
            _ => return Err(io::ErrorKind::InvalidData.into()),
        }
    }
}

struct Process(Child);
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
struct Channel {
    process: Process,
    tx: mpsc::SyncSender<Request>,
    rx: mpsc::Receiver<Reply>,
}
impl Channel {
    fn read(&mut self) -> io::Result<Reply> {
        self.rx.recv_timeout(DEADLINE).map_err(|e| {
            let _ = self.process.0.kill();
            io::Error::other(match e {
                mpsc::RecvTimeoutError::Timeout => "Prazo de 20 s do corretor excedido.",
                _ => "Corretor interrompido. Verifique os limites de CPU e memória ou o pacote.",
            })
        })
    }
    fn start(bytes: &DictionaryBytes) -> io::Result<Self> {
        let mut cmd = Command::new(std::env::current_exe()?);
        // Configure libmalloc before dyld starts the isolated parser. Large
        // speculative zone reservations count against the address-space cap.
        #[cfg(target_os = "macos")]
        cmd.env("MallocSpaceEfficient", "1")
            .env("MallocMediumZone", "0")
            .env("MallocNanoZone", "0");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut process = Process(
            cmd.arg(ARG)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?,
        );
        let mut input = process.0.stdin.take().ok_or(io::ErrorKind::BrokenPipe)?;
        let mut output = BufReader::new(process.0.stdout.take().ok_or(io::ErrorKind::BrokenPipe)?);
        let (tx, requests) = mpsc::sync_channel::<Request>(1);
        let (replies, rx) = mpsc::sync_channel(1);
        let aff = bytes.aff.clone();
        let dic = bytes.dic.clone();
        // The watchdog also covers blocked pipe writes. Never wait on I/O in the UI.
        std::thread::Builder::new()
            .name("spell-pipe".into())
            .spawn(move || -> io::Result<()> {
                send(&mut input, &aff)?;
                send(&mut input, &dic)?;
                drop((aff, dic));
                loop {
                    input.flush()?;
                    let frame = receive(&mut output, MAX_FRAME)?;
                    let reply = serde_json::from_slice::<Reply>(&frame)?;
                    if replies.send(reply).is_err() {
                        return Ok(());
                    }
                    let Ok(request) = requests.recv() else {
                        return Ok(());
                    };
                    send(&mut input, &serde_json::to_vec(&request)?)?;
                }
            })?;
        let mut channel = Self { process, tx, rx };
        match channel.read()? {
            Reply::Ready => Ok(channel),
            Reply::Invalid(msg) => Err(io::Error::other(msg)),
            _ => Err(io::ErrorKind::InvalidData.into()),
        }
    }
}

pub(super) struct Engine(Backend);
enum Backend {
    Local(Box<Dictionary>),
    Child(Mutex<Channel>),
}
impl Engine {
    pub(super) fn load(bytes: &DictionaryBytes, id: &str) -> Result<Self> {
        if DESKTOP.load(Ordering::Relaxed) {
            Channel::start(bytes)
                .map(|ch| Self(Backend::Child(Mutex::new(ch))))
                .map_err(|e| invalid_pack(id, e))
        } else {
            // Library consumers and unit tests have no desktop entry point.
            Ok(Self(Backend::Local(Box::new(parse_dictionary(bytes, id)?))))
        }
    }
    fn call(&self, req: Request) -> Option<Reply> {
        let Backend::Child(ch) = &self.0 else {
            return None;
        };
        let mut ch = ch.lock().ok()?;
        ch.tx.try_send(req).ok()?;
        ch.read().ok()
    }
    pub(super) fn check_many(&self, words: &[String]) -> Option<Vec<bool>> {
        if let Backend::Local(dict) = &self.0 {
            return Some(words.iter().map(|w| dict.check(w)).collect());
        }
        match self.call(Request::Check(words.to_vec()))? {
            Reply::Checked(bits) if bits.len() == words.len() => Some(bits),
            _ => None,
        }
    }
    pub(super) fn check(&self, word: &str) -> bool {
        self.check_many(&[word.to_owned()]).is_some_and(|b| b[0])
    }
    pub(super) fn suggest(&self, word: &str, output: &mut Vec<String>) {
        if let Backend::Local(dict) = &self.0 {
            dict.suggest(word, output)
        } else if let Some(Reply::Suggestions(words)) = self.call(Request::Suggest(word.to_owned()))
        {
            output.extend(words)
        }
    }
}
