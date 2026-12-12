use std::io::{self, Read, Write};
use std::num::NonZeroU32;

use ring::{
    aead, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};

const MAGIC: &[u8; 8] = b"ANVILBK1";
const CHUNK: usize = 1024 * 1024;
const TAG: usize = 16;
const HEADER: usize = 36;

fn invalid(msg: &str) -> io::Error {
    io::Error::other(msg)
}

fn key(password: &str, salt: &[u8]) -> io::Result<aead::LessSafeKey> {
    if password.chars().count() < 12 {
        return Err(invalid(
            "Use uma senha de backup com pelo menos 12 caracteres.",
        ));
    }
    let mut bytes = [0; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(600_000).unwrap(),
        salt,
        password.as_bytes(),
        &mut bytes,
    );
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, &bytes);
    bytes.fill(0);
    key.map(aead::LessSafeKey::new)
        .map_err(|_| invalid("Falha ao preparar a criptografia."))
}

fn nonce(header: &[u8; HEADER], index: u64) -> aead::Nonce {
    let mut bytes = [0; 12];
    bytes[..4].copy_from_slice(&header[24..28]);
    bytes[4..].copy_from_slice(&index.to_be_bytes());
    aead::Nonce::assume_unique_for_key(bytes)
}

pub fn encrypt(
    mut plain: impl Read,
    mut output: impl Write,
    length: u64,
    password: &str,
) -> io::Result<()> {
    let mut header = [0; HEADER];
    header[..8].copy_from_slice(MAGIC);
    SystemRandom::new()
        .fill(&mut header[8..28])
        .map_err(|_| invalid("Aleatoriedade indisponível."))?;
    header[28..].copy_from_slice(&length.to_be_bytes());
    let key = key(password, &header[8..24])?;
    output.write_all(&header)?;
    let mut chunk = Vec::with_capacity(CHUNK + TAG);
    for index in 0..length.div_ceil(CHUNK as u64).max(1) {
        let remaining = length.saturating_sub(index * CHUNK as u64);
        chunk.resize(remaining.min(CHUNK as u64) as usize, 0);
        plain.read_exact(&mut chunk)?;
        key.seal_in_place_append_tag(nonce(&header, index), aead::Aad::from(&header), &mut chunk)
            .map_err(|_| invalid("Falha ao criptografar o backup."))?;
        output.write_all(&chunk)?;
    }
    Ok(())
}

pub fn decrypt(
    mut input: impl Read,
    mut output: impl Write,
    maximum: u64,
    password: &str,
) -> io::Result<()> {
    let mut header = [0; HEADER];
    input.read_exact(&mut header)?;
    if &header[..8] != MAGIC {
        return Err(invalid("Formato de backup criptografado desconhecido."));
    }
    let length = u64::from_be_bytes(header[28..].try_into().unwrap());
    if length > maximum {
        return Err(invalid("Backup acima do limite de restauração."));
    }
    let key = key(password, &header[8..24])?;
    let mut chunk = Vec::with_capacity(CHUNK + TAG);
    for index in 0..length.div_ceil(CHUNK as u64).max(1) {
        let remaining = length.saturating_sub(index * CHUNK as u64);
        chunk.resize(remaining.min(CHUNK as u64) as usize + TAG, 0);
        input.read_exact(&mut chunk)?;
        let plain = key
            .open_in_place(nonce(&header, index), aead::Aad::from(&header), &mut chunk)
            .map_err(|_| invalid("Senha incorreta ou backup alterado."))?;
        output.write_all(plain)?;
    }
    if input.read(&mut [0; 1])? != 0 {
        return Err(invalid("Dados excedentes no backup."));
    }
    Ok(())
}
