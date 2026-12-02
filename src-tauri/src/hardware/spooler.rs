//! Integração nativa com o Windows Print Spooler (`winspool.drv`) para envio RAW ESC/POS.
//! Envia bytes diretamente à fila do driver Windows sem abrir diálogos de navegador.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemPrinter {
    pub name: String,
    pub port_name: String,
    pub driver_name: String,
    pub is_default: bool,
    pub printer_type: String,
}

#[cfg(target_os = "windows")]
mod win32 {
    use super::SystemPrinter;
    use std::ffi::{c_void, OsString};
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::ptr::{null, null_mut};

    const PRINTER_ENUM_LOCAL: u32 = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: u32 = 0x0000_0004;

    #[repr(C)]
    struct DocInfo1W {
        p_doc_name: *const u16,
        p_output_file: *const u16,
        p_datatype: *const u16,
    }

    #[repr(C)]
    struct PrinterInfo2W {
        p_server_name: *mut u16,
        p_printer_name: *mut u16,
        p_share_name: *mut u16,
        p_port_name: *mut u16,
        p_driver_name: *mut u16,
        p_comment: *mut u16,
        p_location: *mut u16,
        p_dev_mode: *mut c_void,
        p_sep_file: *mut u16,
        p_print_processor: *mut u16,
        p_datatype: *mut u16,
        p_parameters: *mut u16,
        p_security_descriptor: *mut c_void,
        attributes: u32,
        priority: u32,
        default_priority: u32,
        start_time: u32,
        until_time: u32,
        status: u32,
        c_jobs: u32,
        average_ppm: u32,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn EnumPrintersW(
            flags: u32,
            name: *const u16,
            level: u32,
            p_printer_enum: *mut u8,
            cb_buf: u32,
            pcb_needed: *mut u32,
            pc_returned: *mut u32,
        ) -> i32;

        fn GetDefaultPrinterW(psz_buffer: *mut u16, pcch_buffer: *mut u32) -> i32;

        fn OpenPrinterW(
            p_printer_name: *const u16,
            ph_printer: *mut *mut c_void,
            p_default: *mut c_void,
        ) -> i32;

        fn StartDocPrinterW(h_printer: *mut c_void, level: u32, p_doc_info: *const DocInfo1W)
            -> u32;

        fn StartPagePrinter(h_printer: *mut c_void) -> i32;

        fn WritePrinter(
            h_printer: *mut c_void,
            p_buf: *const u8,
            cb_buf: u32,
            pc_written: *mut u32,
        ) -> i32;

        fn EndPagePrinter(h_printer: *mut c_void) -> i32;
        fn EndDocPrinter(h_printer: *mut c_void) -> i32;
        fn ClosePrinter(h_printer: *mut c_void) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    unsafe fn from_wide_ptr(ptr: *const u16) -> String {
        if ptr.is_null() {
            return String::new();
        }
        let mut len = 0usize;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        OsString::from_wide(slice).to_string_lossy().into_owned()
    }

    fn get_default_printer_name() -> Option<String> {
        let mut needed: u32 = 0;
        unsafe {
            GetDefaultPrinterW(null_mut(), &mut needed);
            if needed == 0 {
                return None;
            }
            let mut buf = vec![0u16; needed as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut needed) != 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let name = OsString::from_wide(&buf[..end]).to_string_lossy().into_owned();
                if !name.is_empty() {
                    return Some(name);
                }
            }
        }
        None
    }

    fn classify_printer_type(port: &str, driver: &str, name: &str) -> String {
        let joined = format!("{} {} {}", port, driver, name).to_lowercase();
        if joined.contains("usb") {
            "usb".to_string()
        } else if joined.contains("com") {
            "serial".to_string()
        } else if joined.contains("pdf") || joined.contains("xps") || joined.contains("onenote") {
            "virtual".to_string()
        } else {
            "spooler".to_string()
        }
    }

    pub fn enumerate_printers() -> Result<Vec<SystemPrinter>, String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut needed: u32 = 0;
        let mut returned: u32 = 0;

        unsafe {
            EnumPrintersW(flags, null(), 2, null_mut(), 0, &mut needed, &mut returned);
            if needed == 0 {
                return Ok(vec![]);
            }

            let mut buffer = vec![0u8; needed as usize];
            let ok = EnumPrintersW(
                flags,
                null(),
                2,
                buffer.as_mut_ptr(),
                needed,
                &mut needed,
                &mut returned,
            );
            if ok == 0 {
                return Err(format!(
                    "Falha ao enumerar impressoras do Windows (Win32 erro {}).",
                    GetLastError()
                ));
            }

            let default_name = get_default_printer_name();
            let infos = std::slice::from_raw_parts(
                buffer.as_ptr() as *const PrinterInfo2W,
                returned as usize,
            );

            let mut result = Vec::with_capacity(returned as usize);
            for info in infos {
                let name = from_wide_ptr(info.p_printer_name);
                if name.is_empty() {
                    continue;
                }
                let port_name = from_wide_ptr(info.p_port_name);
                let driver_name = from_wide_ptr(info.p_driver_name);
                let is_default = default_name
                    .as_ref()
                    .map(|d| d.eq_ignore_ascii_case(&name))
                    .unwrap_or(false);
                let printer_type = classify_printer_type(&port_name, &driver_name, &name);

                result.push(SystemPrinter {
                    name,
                    port_name,
                    driver_name,
                    is_default,
                    printer_type,
                });
            }

            Ok(result)
        }
    }

    pub fn send_raw(printer_name: &str, doc_title: &str, bytes: &[u8]) -> Result<usize, String> {
        if printer_name.trim().is_empty() {
            return Err("Nome da impressora não informado.".to_string());
        }
        if bytes.is_empty() {
            return Err("Buffer de impressão vazio.".to_string());
        }

        let wide_printer = to_wide_null(printer_name.trim());
        let wide_doc = to_wide_null(doc_title);
        let wide_raw = to_wide_null("RAW");

        unsafe {
            let mut handle: *mut c_void = null_mut();
            if OpenPrinterW(wide_printer.as_ptr(), &mut handle, null_mut()) == 0 || handle.is_null()
            {
                return Err(format!(
                    "Não foi possível abrir a impressora '{}' no Windows Spooler (Win32 erro {}).",
                    printer_name,
                    GetLastError()
                ));
            }

            let doc_info = DocInfo1W {
                p_doc_name: wide_doc.as_ptr(),
                p_output_file: null(),
                p_datatype: wide_raw.as_ptr(),
            };

            let job_id = StartDocPrinterW(handle, 1, &doc_info);
            if job_id == 0 {
                let err = GetLastError();
                ClosePrinter(handle);
                return Err(format!(
                    "Falha ao iniciar documento RAW na impressora '{}' (Win32 erro {}).",
                    printer_name, err
                ));
            }

            if StartPagePrinter(handle) == 0 {
                let err = GetLastError();
                EndDocPrinter(handle);
                ClosePrinter(handle);
                return Err(format!(
                    "Falha ao iniciar página no spooler para '{}' (Win32 erro {}).",
                    printer_name, err
                ));
            }

            let mut total_written: usize = 0;
            while total_written < bytes.len() {
                let remaining = &bytes[total_written..];
                let chunk_len = remaining.len().min(u32::MAX as usize) as u32;
                let mut written: u32 = 0;
                if WritePrinter(handle, remaining.as_ptr(), chunk_len, &mut written) == 0 {
                    let err = GetLastError();
                    EndPagePrinter(handle);
                    EndDocPrinter(handle);
                    ClosePrinter(handle);
                    return Err(format!(
                        "Falha ao gravar bytes RAW na impressora '{}' (Win32 erro {}).",
                        printer_name, err
                    ));
                }
                if written == 0 {
                    break;
                }
                total_written += written as usize;
            }

            EndPagePrinter(handle);
            EndDocPrinter(handle);
            ClosePrinter(handle);

            if total_written != bytes.len() {
                return Err(format!(
                    "Envio incompleto ao spooler da impressora '{}': {} de {} bytes.",
                    printer_name,
                    total_written,
                    bytes.len()
                ));
            }

            Ok(total_written)
        }
    }
}

pub fn enumerate_windows_printers() -> Result<Vec<SystemPrinter>, String> {
    #[cfg(target_os = "windows")]
    {
        win32::enumerate_printers()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Spooler nativo Windows disponível apenas em sistemas Windows.".to_string())
    }
}

pub fn send_raw_bytes_to_printer(
    printer_name: &str,
    doc_title: &str,
    bytes: &[u8],
) -> Result<usize, String> {
    #[cfg(target_os = "windows")]
    {
        win32::send_raw(printer_name, doc_title, bytes)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (printer_name, doc_title, bytes);
        Err("Impressão RAW via Windows Spooler disponível apenas no Windows.".to_string())
    }
}
