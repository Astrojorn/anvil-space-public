use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::time::Duration;

use ring::rand::{SecureRandom, SystemRandom};

use crate::{Error, Result, Workspace};

pub(crate) const GENERATION_PATH: &str = ".tela/mutation-generation";
pub(crate) const LOCK_PATH: &str = ".tela/mcp.lock";
pub(crate) const LOCK_BUSY: &str = "O workspace está ocupado com outra gravação. Tente novamente.";

impl Workspace {
    pub(crate) fn lock_mutations(&self) -> Result<File> {
        let path = self.resolve(LOCK_PATH)?;
        let parent = path
            .parent()
            .ok_or_else(|| Error::InvalidPath(LOCK_PATH.into()))?;
        fs::create_dir_all(parent)?;
        let file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(path)?;
        for _ in 0..40 {
            match file.try_lock() {
                Ok(()) => return Ok(file),
                Err(fs::TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(25)),
                Err(error) => return Err(io::Error::other(error).into()),
            }
        }
        Err(io::Error::new(io::ErrorKind::WouldBlock, LOCK_BUSY).into())
    }

    /// Reserve a desktop or MCP mutation. Retain the handle until work finishes.
    pub fn begin_mutation(&self) -> Result<File> {
        let lock = self.lock_mutations()?;
        self.mark_mutation()?;
        Ok(lock)
    }

    pub(crate) fn mark_mutation(&self) -> Result<()> {
        let path = self.resolve(GENERATION_PATH)?;
        let parent = path
            .parent()
            .ok_or_else(|| Error::InvalidPath(GENERATION_PATH.into()))?;
        let mut generation = [0; 16];
        SystemRandom::new()
            .fill(&mut generation)
            .map_err(|_| io::Error::other("Falha ao identificar a alteração do workspace."))?;
        // Only concurrent snapshots need this marker. Publish it atomically, without
        // flushing a second time to disk for every autosave.
        let mut stage = tempfile::Builder::new()
            .prefix(".tmp")
            .tempfile_in(parent)?;
        stage.write_all(&generation)?;
        stage.persist(path).map_err(|error| error.error)?;
        Ok(())
    }

    pub(crate) fn mutation_generation(&self) -> Result<Option<[u8; 16]>> {
        use std::io::Read as _;

        let path = self.resolve(GENERATION_PATH)?;
        let mut file = match File::open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let mut generation = [0; 16];
        file.read_exact(&mut generation)?;
        Ok(Some(generation))
    }
}
