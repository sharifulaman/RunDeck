fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_manifest_file("RunDeck.exe.manifest");
        res.compile().unwrap();
    }
    tauri_build::build()
}
