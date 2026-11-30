use konnexy_pdv_core_lib::hardware::EscPosBuilder;

#[test]
fn test_esc_pos_builder_58mm_and_80mm() {
    let mut b58 = EscPosBuilder::new(58);
    b58.align_center()
        .bold(true)
        .text_line("TESTE 58MM")
        .divider()
        .row("PRODUTO 1", "R$ 15,00")
        .cut();
    let bytes58 = b58.build();
    assert!(!bytes58.is_empty());
    assert_eq!(&bytes58[0..2], &[0x1B, 0x40]); // ESC @

    let mut b80 = EscPosBuilder::new(80);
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
