//! These limits apply to the spelling child only, before it reads the dictionary.
use std::io;
pub const MEMORY: usize = 256 * 1024 * 1024;
pub const CPU_SECONDS: u64 = 5;

#[cfg(windows)]
pub struct Limits(std::os::windows::io::OwnedHandle);
#[cfg(windows)]
impl Limits {
    pub fn install() -> io::Result<Self> {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::System::{JobObjects::*, Threading::GetCurrentProcess};
        // SAFETY: unnamed private job, owned for the lifetime of this child.
        unsafe {
            let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if raw.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Self(OwnedHandle::from_raw_handle(raw));
            job.configure(true)?;
            if AssignProcessToJobObject(job.0.as_raw_handle(), GetCurrentProcess()) == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }
    }
    fn configure(&self, parsing: bool) -> io::Result<()> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::System::JobObjects::*;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.ProcessMemoryLimit = MEMORY;
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_PROCESS_MEMORY;
        if parsing {
            info.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_PROCESS_TIME;
            info.BasicLimitInformation.PerProcessUserTimeLimit = (CPU_SECONDS * 10_000_000) as i64;
        }
        // SAFETY: the buffer and the class have matching size and layout.
        let ok = unsafe {
            SetInformationJobObject(
                self.0.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&info) as u32,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
    pub fn loaded(&self) -> io::Result<()> {
        self.configure(false)
    }
}

// The Linux loader maps GTK and WebKit before main(). RLIMIT_AS counts all
// their mapped code too. Snapshot the baseline before reading any IPC data,
// then bound additional address space and keep any stricter inherited limit.
#[cfg(target_os = "linux")]
fn address_space_limit() -> io::Result<libc::rlim_t> {
    let stat = std::fs::read_to_string("/proc/self/statm")?;
    let pages = stat
        .split_whitespace()
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|pages| *pages > 0)
        .ok_or(io::ErrorKind::InvalidData)?;
    // SAFETY: sysconf only reads the kernel page size.
    let size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    if size <= 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    pages
        .checked_mul(size as u64)
        .and_then(|n| n.checked_add(MEMORY as u64))
        .and_then(|n| libc::rlim_t::try_from(n).ok())
        .ok_or_else(|| io::ErrorKind::InvalidData.into())
}

// Darwin rejects an address-space limit below the process's existing mappings.
// Account for dyld and the shared cache before accepting any dictionary data.
#[cfg(target_os = "macos")]
fn address_space_limit() -> io::Result<libc::rlim_t> {
    let mut info = std::mem::MaybeUninit::<libc::proc_taskinfo>::uninit();
    let size = std::mem::size_of::<libc::proc_taskinfo>() as libc::c_int;
    // SAFETY: query only this process, and read the buffer only on a complete response.
    let baseline = unsafe {
        let count = libc::proc_pidinfo(
            libc::getpid(),
            libc::PROC_PIDTASKINFO,
            0,
            info.as_mut_ptr().cast(),
            size,
        );
        if count != size {
            return Err(io::ErrorKind::InvalidData.into());
        }
        info.assume_init().pti_virtual_size
    };
    if baseline == 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    baseline
        .checked_add(MEMORY as u64)
        .ok_or_else(|| io::ErrorKind::InvalidData.into())
}

#[cfg(unix)]
pub struct Limits(libc::rlimit);
#[cfg(unix)]
impl Limits {
    pub fn install() -> io::Result<Self> {
        // SAFETY: single-purpose child before reading stdin. Keep the original hard
        // CPU ceiling so the soft threshold can be restored after parsing.
        unsafe {
            let mut mem: libc::rlimit = std::mem::zeroed();
            let mut cpu: libc::rlimit = std::mem::zeroed();
            if libc::getrlimit(libc::RLIMIT_AS, &mut mem) != 0
                || libc::getrlimit(libc::RLIMIT_CPU, &mut cpu) != 0
            {
                return Err(io::Error::last_os_error());
            }
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            let ceiling = address_space_limit()?;
            #[cfg(not(any(target_os = "linux", target_os = "macos")))]
            let ceiling = MEMORY as libc::rlim_t;
            mem.rlim_max = mem.rlim_max.min(ceiling);
            mem.rlim_cur = mem.rlim_cur.min(mem.rlim_max);
            let limited = libc::rlimit {
                rlim_cur: cpu.rlim_cur.min(CPU_SECONDS as libc::rlim_t),
                rlim_max: cpu.rlim_max,
            };
            let mut mask: libc::sigset_t = std::mem::zeroed();
            if libc::sigemptyset(&mut mask) != 0
                || libc::sigaddset(&mut mask, libc::SIGXCPU) != 0
                || libc::signal(libc::SIGXCPU, libc::SIG_DFL) == libc::SIG_ERR
                || libc::sigprocmask(libc::SIG_UNBLOCK, &mask, std::ptr::null_mut()) != 0
                || libc::setrlimit(libc::RLIMIT_AS, &mem) != 0
                || libc::setrlimit(libc::RLIMIT_CPU, &limited) != 0
            {
                return Err(io::Error::last_os_error());
            }
            Ok(Self(cpu))
        }
    }
    pub fn loaded(&self) -> io::Result<()> {
        // SAFETY: restore the inherited CPU threshold, leaving the memory cap in place.
        if unsafe { libc::setrlimit(libc::RLIMIT_CPU, &self.0) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
