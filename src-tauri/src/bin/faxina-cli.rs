fn main() {
    let raw: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    let result = faxina_lib::cli::utf8_args(&raw)
        .and_then(|args| faxina_lib::cli::run(&args, &mut std::io::stdout().lock()));
    if let Err(e) = result {
        eprintln!("{e}");
        std::process::exit(2);
    }
}
