// No console window behind the frog in a release build.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    nibbit_pet_lib::run()
}
