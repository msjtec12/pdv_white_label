//! Motor Nativo de Impressão ESC/POS e Abstração de Hardware Comercial
//!
//! Suporta impressoras térmicas de 58mm (32 colunas) e 80mm (48 colunas),
//! formatação de texto, alinhamento, corte de guilhotina e abertura de gaveta.

pub struct EscPosBuilder {
    buffer: Vec<u8>,
    width_cols: usize,
}

impl EscPosBuilder {
    pub fn new(width_mm: u32) -> Self {
        let width_cols = if width_mm <= 58 { 32 } else { 48 };
        let mut builder = Self {
            buffer: Vec::new(),
            width_cols,
        };
        // Inicializar impressora (ESC @)
        builder.buffer.extend_from_slice(&[0x1B, 0x40]);
        builder
    }

    pub fn align_left(&mut self) -> &mut Self {
        self.buffer.extend_from_slice(&[0x1B, 0x61, 0x00]);
        self
    }

    pub fn align_center(&mut self) -> &mut Self {
        self.buffer.extend_from_slice(&[0x1B, 0x61, 0x01]);
        self
    }

    pub fn align_right(&mut self) -> &mut Self {
        self.buffer.extend_from_slice(&[0x1B, 0x61, 0x02]);
        self
    }

    pub fn bold(&mut self, enabled: bool) -> &mut Self {
        self.buffer.extend_from_slice(&[0x1B, 0x45, if enabled { 1 } else { 0 }]);
        self
    }

    pub fn text(&mut self, text: &str) -> &mut Self {
        self.buffer.extend_from_slice(text.as_bytes());
        self
    }

    pub fn text_line(&mut self, text: &str) -> &mut Self {
        self.text(text);
        self.feed_lines(1);
        self
    }

    pub fn divider(&mut self) -> &mut Self {
        let line = "-".repeat(self.width_cols);
        self.text_line(&line);
        self
    }

    pub fn double_divider(&mut self) -> &mut Self {
        let line = "=".repeat(self.width_cols);
        self.text_line(&line);
        self
    }

    pub fn row(&mut self, left: &str, right: &str) -> &mut Self {
        let left_len = left.chars().count();
        let right_len = right.chars().count();

        if left_len + right_len >= self.width_cols {
            // Linha muito longa: imprime left na linha atual e right alinhado à direita na próxima
            self.text_line(left);
            self.align_right().text_line(right).align_left();
        } else {
            let spaces = " ".repeat(self.width_cols - left_len - right_len);
            let combined = format!("{}{}{}", left, spaces, right);
            self.text_line(&combined);
        }
        self
    }

    pub fn feed_lines(&mut self, lines: u8) -> &mut Self {
        for _ in 0..lines {
            self.buffer.push(0x0A); // LF
        }
        self
    }

    pub fn cut(&mut self) -> &mut Self {
        // Alimentar 4 linhas antes de cortar para garantir visibilidade
        self.feed_lines(4);
        // Comando de corte parcial/total de papel (GS V 0)
        self.buffer.extend_from_slice(&[0x1D, 0x56, 0x00]);
        self
    }

    pub fn open_drawer(&mut self) -> &mut Self {
        // Pulso elétrico para pino 2 da gaveta RJ11 (ESC p 0 25 250)
        self.buffer.extend_from_slice(&[0x1B, 0x70, 0x00, 0x19, 0xFA]);
        self
    }

    pub fn build(self) -> Vec<u8> {
        self.buffer
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_esc_pos_initialization_and_cut() {
        let mut builder = EscPosBuilder::new(58);
        builder
            .align_center()
            .bold(true)
            .text_line("TESTE PDV CORE")
            .bold(false)
            .divider()
            .row("ITEM A", "R$ 10,00")
            .cut();

        let bytes = builder.build();
        assert!(!bytes.is_empty());
        // Deve conter ESC @ no início
        assert_eq!(&bytes[0..2], &[0x1B, 0x40]);
        // Deve conter comando de corte GS V 0 no final
        assert_eq!(&bytes[bytes.len() - 3..], &[0x1D, 0x56, 0x00]);
    }

    #[test]
    fn test_open_drawer_command() {
        let mut builder = EscPosBuilder::new(80);
        builder.open_drawer();
        let bytes = builder.build();
        assert_eq!(&bytes[2..7], &[0x1B, 0x70, 0x00, 0x19, 0xFA]);
    }
}
