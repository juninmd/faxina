//! The categories the review shows. Every definition names exactly one, and [`ORDER`] is the order
//! the UI lists them: what the system rebuilds first, then browsers, communication, games, media,
//! office work, development (language tools, editors, containers), AI and, last, the installer
//! leftovers that are opt-in.
//!
//! [`ORDER`] is serialized with every junk scan, so the frontend never guesses the order. The copy
//! in `src/lib/grouping.ts` is only the fallback used before the first scan.

#![allow(dead_code)]

pub const SISTEMA: &str = "Sistema";
pub const NAVEGADORES: &str = "Navegadores";
pub const COMUNICACAO: &str = "Comunicação";
pub const JOGOS: &str = "Jogos";
pub const MIDIA: &str = "Mídia e design";
pub const PRODUTIVIDADE: &str = "Produtividade";
pub const DESENVOLVIMENTO: &str = "Desenvolvimento";
pub const EDITORES: &str = "Editores e IDEs";
pub const INFRA: &str = "Contêineres e infra";
pub const IA: &str = "Inteligência artificial";
pub const INSTALADORES: &str = "Instaladores";

/// Display order shared by the review, the coverage filter and the command palette.
pub const ORDER: &[&str] = &[
    SISTEMA,
    NAVEGADORES,
    COMUNICACAO,
    JOGOS,
    MIDIA,
    PRODUTIVIDADE,
    DESENVOLVIMENTO,
    EDITORES,
    INFRA,
    IA,
    INSTALADORES,
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn order_lists_every_group_once() {
        let mut seen = ORDER.to_vec();
        seen.sort_unstable();
        seen.dedup();
        assert_eq!(seen.len(), ORDER.len(), "ORDER repeats a group");
        for group in [
            SISTEMA,
            NAVEGADORES,
            COMUNICACAO,
            JOGOS,
            MIDIA,
            PRODUTIVIDADE,
            DESENVOLVIMENTO,
            EDITORES,
            INFRA,
            IA,
            INSTALADORES,
        ] {
            assert!(ORDER.contains(&group), "{group} is missing from ORDER");
        }
        assert_eq!(ORDER.len(), 11);
    }
}
