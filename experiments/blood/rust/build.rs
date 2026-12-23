fn main() {
    println!("cargo:rerun-if-env-changed=SOL_BLOOD_DIR");
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() != Ok("wasm32") {
        let dir = std::env::var("SOL_BLOOD_DIR").expect("SOL_BLOOD_DIR: the folder holding libsol.a and libsolt.a");
        println!("cargo:rerun-if-changed={dir}/libsol.a");
        println!("cargo:rustc-link-search=native={dir}");
        println!("cargo:rerun-if-changed={dir}/libsolt.a");
        println!("cargo:rustc-link-arg-bins=-lsolt");
        println!("cargo:rustc-link-arg-bins=-lsol");
        println!("cargo:rustc-link-arg-bins=-lm");
    }
}
