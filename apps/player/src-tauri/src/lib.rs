pub mod commands;
pub mod engine;
pub mod model;
pub mod output;
pub mod queue;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            commands::install(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::audio_load,
            commands::audio_play,
            commands::audio_pause,
            commands::audio_stop,
            commands::audio_seek,
            commands::audio_set_volume,
            media::media_file,
            commands::audio_next,
            commands::audio_previous,
            commands::audio_set_shuffle,
            commands::audio_set_repeat,
            commands::audio_replace_queue,
            commands::audio_add_to_end,
            commands::audio_play_next,
            commands::audio_move_entry,
            commands::audio_remove_entry,
            commands::audio_clear,
            commands::audio_get_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Muri Music");
}
mod media;
