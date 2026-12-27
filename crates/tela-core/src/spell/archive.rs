use super::{AFFIX_LIMIT, LICENSE_LIMIT, WORDLIST_LIMIT};
// Canonical stored ZIP only. Validate the two sets of headers before allocating the archive.
pub(super) fn layout(b: &[u8], id: &str) -> Result<(), String> {
    let err = "Formato ZIP não permitido.";
    let end = b.len().checked_sub(22).ok_or(err)?;
    let e = &b[end..];
    let u32at = |p: &[u8], i: usize| u32::from_le_bytes(p[i..i + 4].try_into().unwrap()) as usize;
    if e[..12] != [80, 75, 5, 6, 0, 0, 0, 0, 3, 0, 3, 0] || e[20..] != [0, 0] {
        return Err(err.into());
    }
    let central = u32at(e, 16);
    if central > end || end - central != u32at(e, 12) {
        return Err(err.into());
    }
    let (mut c, mut l) = (central, 0usize);
    for (name, cap) in [
        (format!("{id}.aff"), AFFIX_LIMIT),
        (format!("{id}.dic"), WORDLIST_LIMIT),
        ("LICENSE".into(), LICENSE_LIMIT),
    ] {
        let n = name.len();
        let h = b.get(c..c + 46 + n).ok_or(err)?;
        let local = b.get(l..l + 30 + n).ok_or(err)?;
        let size = u32at(h, 20);
        if h[..4] != [80, 75, 1, 2]
            || local[..4] != [80, 75, 3, 4]
            || local[4..30] != h[6..32]
            || h[8..12] != [0; 4]
            || size == 0
            || size as u64 > cap
            || u32at(h, 24) != size
            || h[28..36] != [n as u8, 0, 0, 0, 0, 0, 0, 0]
            || u32at(h, 38) != 0o100644 << 16
            || u32at(h, 42) != l
            || &h[46..] != name.as_bytes()
            || &local[30..] != name.as_bytes()
        {
            return Err(err.into());
        }
        c += 46 + n;
        l += 30 + n + size;
    }
    if l != central || c != end {
        return Err(err.into());
    }
    Ok(())
}
