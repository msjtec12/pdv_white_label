//! Proteção de segredos locais (ex: `sync_token`) utilizando Windows DPAPI
//! (`CryptProtectData` / `CryptUnprotectData`, vinculado ao usuário atual do Windows).
//!
//! Formato armazenado no SQLite: `dpapi:<hex>` no Windows.
//! Migra transparentemente tokens legados em texto plano ao salvar ou ler.

pub const DPAPI_PREFIX: &str = "dpapi:";
const ENTROPY_BYTES: &[u8] = b"KONNEXY_PDV_DPAPI_SYNC_V1";

pub fn is_protected_secret(value: &str) -> bool {
    value.trim().starts_with(DPAPI_PREFIX)
}

#[cfg(windows)]
mod win_dpapi {
    use super::ENTROPY_BYTES;
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn protect_bytes(plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = plain.to_vec();
        let mut entropy = ENTROPY_BYTES.to_vec();

        let in_blob = DataBlob {
            cb_data: u32::try_from(input.len()).map_err(|_| "Segredo muito grande".to_string())?,
            pb_data: input.as_mut_ptr(),
        };
        let entropy_blob = DataBlob {
            cb_data: entropy.len() as u32,
            pb_data: entropy.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                ptr::null(),
                &entropy_blob,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };

        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Falha ao criptografar token com Windows DPAPI (CryptProtectData).".to_string());
        }

        let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
        let result = slice.to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(result)
    }

    pub fn unprotect_bytes(cipher: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = cipher.to_vec();
        let mut entropy = ENTROPY_BYTES.to_vec();

        let in_blob = DataBlob {
            cb_data: u32::try_from(input.len()).map_err(|_| "Cipher DPAPI muito grande".to_string())?,
            pb_data: input.as_mut_ptr(),
        };
        let entropy_blob = DataBlob {
            cb_data: entropy.len() as u32,
            pb_data: entropy.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                ptr::null_mut(),
                &entropy_blob,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };

        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Falha ao descriptografar token com Windows DPAPI (CryptUnprotectData).".to_string());
        }

        let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
        let result = slice.to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(result)
    }
}

/// Criptografa segredo (ex: `sync_token`) para persistência segura em disco.
/// No Windows utiliza DPAPI nativo (`CryptProtectData`); fora do Windows preserva compatibilidade de CI.
pub fn protect_secret(plaintext: &str) -> Result<String, String> {
    let trimmed = plaintext.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.starts_with(DPAPI_PREFIX) {
        return Ok(trimmed.to_string());
    }

    #[cfg(windows)]
    {
        let encrypted = win_dpapi::protect_bytes(trimmed.as_bytes())?;
        Ok(format!("{}{}", DPAPI_PREFIX, hex::encode(encrypted)))
    }

    #[cfg(not(windows))]
    {
        Ok(trimmed.to_string())
    }
}

/// Descriptografa segredo persistido. Aceita transparentemente tokens legados em texto plano
/// (permitindo migração sem quebra) e descriptografa blobs `dpapi:<hex>` via Windows DPAPI.
pub fn unprotect_secret(stored: &str) -> Result<String, String> {
    let trimmed = stored.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }

    if let Some(hex_part) = trimmed.strip_prefix(DPAPI_PREFIX) {
        #[cfg(windows)]
        {
            let bytes = hex::decode(hex_part)
                .map_err(|_| "Blob DPAPI inválido (hex corrompido).".to_string())?;
            let plain = win_dpapi::unprotect_bytes(&bytes)?;
            return String::from_utf8(plain)
                .map_err(|_| "Token descriptografado não é UTF-8 válido.".to_string());
        }

        #[cfg(not(windows))]
        {
            let _ = hex_part;
            return Err("Blob DPAPI do Windows não pode ser descriptografado em outro SO.".to_string());
        }
    }

    // Fallback transparente para tokens legados antes da migração para DPAPI
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dpapi_secret_roundtrip() {
        let token = "knx_sync_0123456789abcdef0123456789abcdef";
        let protected = protect_secret(token).expect("protect_secret deve concluir");

        #[cfg(windows)]
        {
            assert!(
                protected.starts_with(DPAPI_PREFIX),
                "No Windows o token deve ser protegido com prefixo dpapi:"
            );
            assert_ne!(protected, token);
            assert!(!protected.contains(token));
        }

        let recovered = unprotect_secret(&protected).expect("unprotect_secret deve restaurar token");
        assert_eq!(recovered, token);

        // Compatibilidade com token legado em texto plano
        assert_eq!(unprotect_secret(token).unwrap(), token);
    }
}
