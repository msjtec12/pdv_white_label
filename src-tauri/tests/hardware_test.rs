use konnexy_pdv_core_lib::hardware::spooler::{
    enumerate_windows_printers, send_raw_bytes_to_printer,
};
use konnexy_pdv_core_lib::hardware::EscPosBuilder;

#[test]
fn test_esc_pos_builder_58mm_and_80mm() {
    let mut b58 = EscPosBuilder::new(58);
    assert_eq!(b58.width_cols(), 32);
    b58.align_center()
        .bold(true)
        .text_line("TESTE 58MM — AÇÃO")
        .divider()
        .row("PRODUTO 1", "R$ 15,00")
        .cut();
    let bytes58 = b58.build();
    assert!(!bytes58.is_empty());
    assert_eq!(&bytes58[0..2], &[0x1B, 0x40]); // ESC @
    assert_eq!(&bytes58[bytes58.len() - 3..], &[0x1D, 0x56, 0x00]); // GS V 0

    let mut b80 = EscPosBuilder::new(80);
    assert_eq!(b80.width_cols(), 48);
    b80.align_center()
        .bold(true)
        .text_line("TESTE 80MM")
        .divider()
        .row("PRODUTO EM 80MM", "R$ 150,00")
        .open_drawer()
        .cut();
    let bytes80 = b80.build();
    assert!(!bytes80.is_empty());
}

#[test]
#[cfg(target_os = "windows")]
fn test_windows_spooler_enumeration_and_invalid_printer_rejection() {
    let printers = enumerate_windows_printers().expect("EnumPrintersW deve responder sem erro");
    // O Windows possui ao menos uma impressora do sistema (ex.: Microsoft Print to PDF), ou lista vazia válida
    for p in &printers {
        assert!(!p.name.trim().is_empty());
    }

    // Enviar RAW para impressora inexistente deve falhar com erro real do Win32 Spooler
    let err = send_raw_bytes_to_printer(
        "KONNEXY_PRINTER_INEXISTENTE_99999",
        "Teste",
        &[0x1B, 0x40],
    );
    assert!(err.is_err());
    assert!(err.unwrap_err().contains("Win32 erro"));
}
