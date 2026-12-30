#[path = "../src/spell_limits.rs"]
mod spell_limits;
use spell_limits::{Limits, CPU_SECONDS, MEMORY};
use std::{
    process::{Command, Stdio},
    time::{Duration, Instant},
};

// A busy CI runner can schedule the probe for a fraction of wall time.
// Measure user CPU, which is what the Windows job actually limits.
#[cfg(windows)]
fn user_cpu() -> Duration {
    // SAFETY: valid pseudo-handle of this process.
    process_cpu(unsafe { windows_sys::Win32::System::Threading::GetCurrentProcess() })
}

#[cfg(windows)]
fn process_cpu(handle: windows_sys::Win32::Foundation::HANDLE) -> Duration {
    use windows_sys::Win32::{Foundation::FILETIME, System::Threading::GetProcessTimes};
    let [mut start, mut end, mut kernel, mut user] = [FILETIME::default(); 4];
    // SAFETY: live process handle and four distinct writable outputs.
    assert_ne!(
        unsafe { GetProcessTimes(handle, &mut start, &mut end, &mut kernel, &mut user,) },
        0
    );
    Duration::from_nanos((((user.dwHighDateTime as u64) << 32) | user.dwLowDateTime as u64) * 100)
}

#[cfg(unix)]
fn user_cpu() -> Duration {
    // SAFETY: getrusage initializes the output on success.
    unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();
        assert_eq!(libc::getrusage(libc::RUSAGE_SELF, &mut usage), 0);
        Duration::from_secs(usage.ru_utime.tv_sec as u64)
            + Duration::from_micros(usage.ru_utime.tv_usec as u64)
    }
}

#[test]
fn limit_probe() {
    let Ok(mode) = std::env::var("ANVIL_LIMIT_TEST") else {
        return;
    };
    // Model the virtual footprint of the packaged desktop before parsing.
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    let _mapping = {
        // SAFETY: private inaccessible mapping, released at child exit.
        let addr = unsafe {
            libc::mmap(
                std::ptr::null_mut(),
                MEMORY,
                libc::PROT_NONE,
                libc::MAP_ANONYMOUS | libc::MAP_PRIVATE,
                -1,
                0,
            )
        };
        assert_ne!(addr, libc::MAP_FAILED);
        addr
    };
    let limits = Limits::install().expect("cannot apply OS limits");
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        let mut ordinary = Vec::<u8>::new();
        ordinary.try_reserve_exact(32 * 1024 * 1024).unwrap();
        std::hint::black_box(ordinary);
    }
    let reject = || {
        let mut v = Vec::<u8>::new();
        assert!(
            v.try_reserve_exact(MEMORY + 1024 * 1024).is_err(),
            "allocation succeeded"
        );
    };
    reject();
    if mode == "ready" {
        limits.loaded().unwrap();
        reject();
    }
    let start = user_cpu();
    let mut x = 0_u64;
    while user_cpu().saturating_sub(start) < Duration::from_secs(CPU_SECONDS + 3) {
        for _ in 0..1000000 {
            x = std::hint::black_box(x.wrapping_add(1));
        }
    }
    std::process::exit(42);
}

#[test]
fn cpu_only_during_parse_and_memory_throughout() {
    for mode in ["parse", "ready"] {
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "limit_probe", "--nocapture"])
            .env("ANVIL_LIMIT_TEST", mode)
            .stdin(Stdio::null())
            .spawn()
            .unwrap();
        let start = Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait().unwrap() {
                break status;
            }
            if start.elapsed() > Duration::from_secs(60) {
                let _ = child.kill();
                let _ = child.wait();
                panic!("test deadline");
            }
            std::thread::sleep(Duration::from_millis(25));
        };
        println!("{mode} {status:?} {:?}", start.elapsed());
        if mode == "ready" {
            assert_eq!(status.code(), Some(42));
        } else {
            assert!(start.elapsed() >= Duration::from_secs(CPU_SECONDS - 1));
            assert!(!status.success() && status.code() != Some(42) && status.code() != Some(101));
            #[cfg(windows)]
            {
                use std::os::windows::io::AsRawHandle;
                let cpu = process_cpu(child.as_raw_handle());
                println!("parser user CPU: {cpu:?}");
                // Native STATUS_QUOTA_EXCEEDED or our independent monitor.
                assert!(matches!(
                    status.code(),
                    Some(spell_limits::CPU_LIMIT_EXIT)
                        | Some(windows_sys::Win32::Foundation::STATUS_QUOTA_EXCEEDED)
                ));
                assert!(cpu >= Duration::from_secs(CPU_SECONDS - 1));
                assert!(cpu <= Duration::from_secs(CPU_SECONDS + 1));
            }
            #[cfg(unix)]
            {
                use std::os::unix::process::ExitStatusExt;
                assert!(matches!(
                    status.signal(),
                    Some(libc::SIGXCPU) | Some(libc::SIGKILL)
                ));
            }
        }
    }
}
