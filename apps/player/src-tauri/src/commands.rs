//! Tauri bridge: one command per `AudioEngine` method. Every command returns the resulting state, and
//! state changes pushed by the audio thread are emitted on `audio://state` (only when they changed).

use crate::engine::{Engine, OutputEvent};
use crate::model::{PlaybackState, QueueEntry, Repeat};
use crate::output::RodioOutput;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub const STATE_EVENT: &str = "audio://state";

pub struct AudioState(pub Arc<Mutex<Engine<RodioOutput>>>);

type Sources = HashMap<String, String>;
type SharedEngine = Arc<Mutex<Engine<RodioOutput>>>;
type EngineSlot = Arc<Mutex<Option<SharedEngine>>>;

fn locked<T>(
    state: &State<'_, AudioState>,
    f: impl FnOnce(&mut Engine<RodioOutput>) -> T,
) -> Result<T, String> {
    let mut engine = state
        .0
        .lock()
        .map_err(|_| "audio engine unavailable".to_owned())?;
    Ok(f(&mut engine))
}

fn publish(app: &AppHandle, state: &PlaybackState) {
    let _ = app.emit(STATE_EVENT, state);
}

/// Builds the engine and wires the audio thread's feedback back into it.
pub fn install(app: &AppHandle) {
    let slot: EngineSlot = Arc::new(Mutex::new(None));
    let feedback_slot = Arc::clone(&slot);
    let handle = app.clone();
    let output = RodioOutput::spawn(move |event: OutputEvent| {
        let Some(engine) = feedback_slot.lock().ok().and_then(|s| s.clone()) else {
            return;
        };
        let snapshot = engine
            .lock()
            .ok()
            .and_then(|mut e| e.on_event(event).then(|| e.state()));
        if let Some(state) = snapshot {
            publish(&handle, &state);
        }
    });
    let engine = Arc::new(Mutex::new(Engine::new(output, seed())));
    if let Ok(mut s) = slot.lock() {
        *s = Some(Arc::clone(&engine));
    }
    app.manage(AudioState(engine));
}

fn seed() -> u32 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() ^ d.as_secs() as u32)
        .unwrap_or(1)
}

macro_rules! command {
    ($name:ident($($arg:ident: $ty:ty),*) => |$engine:ident| $body:expr) => {
        #[tauri::command]
        pub fn $name(app: AppHandle, state: State<'_, AudioState>, $($arg: $ty),*) -> Result<PlaybackState, String> {
            let snapshot = locked(&state, |$engine| {
                let result: Result<(), String> = $body;
                result.map(|()| $engine.state())
            })??;
            publish(&app, &snapshot);
            Ok(snapshot)
        }
    };
}

fn ok<E: std::fmt::Display>(r: Result<(), E>) -> Result<(), String> {
    r.map_err(|e| e.to_string())
}

command!(audio_load(entries: Vec<QueueEntry>, start_entry_id: String, position_ms: u64, sources: Sources)
    => |e| { e.set_sources(sources); ok(e.load(entries, &start_entry_id, position_ms)) });
command!(audio_play() => |e| { e.play(); Ok::<(), String>(()) });
command!(audio_pause() => |e| { e.pause(); Ok::<(), String>(()) });
command!(audio_stop() => |e| { e.stop(); Ok::<(), String>(()) });
command!(audio_seek(position_ms: u64) => |e| { e.seek(position_ms); Ok::<(), String>(()) });
command!(audio_next() => |e| { e.next(); Ok::<(), String>(()) });
command!(audio_previous() => |e| { e.previous(); Ok::<(), String>(()) });
command!(audio_set_shuffle(enabled: bool) => |e| { e.set_shuffle(enabled); Ok::<(), String>(()) });
command!(audio_set_repeat(mode: Repeat) => |e| { e.set_repeat(mode); Ok::<(), String>(()) });
command!(audio_replace_queue(entries: Vec<QueueEntry>, current_entry_id: String, sources: Sources)
    => |e| { e.set_sources(sources); ok(e.replace_queue(entries, &current_entry_id)) });
command!(audio_add_to_end(entries: Vec<QueueEntry>, sources: Sources)
    => |e| { e.set_sources(sources); ok(e.add_to_end(entries)) });
command!(audio_play_next(entries: Vec<QueueEntry>, sources: Sources)
    => |e| { e.set_sources(sources); ok(e.play_next(entries)) });
command!(audio_move_entry(entry_id: String, to_index: usize) => |e| ok(e.move_entry(&entry_id, to_index)));
command!(audio_remove_entry(entry_id: String) => |e| ok(e.remove(&entry_id)));
command!(audio_clear() => |e| { e.clear(); Ok::<(), String>(()) });

#[tauri::command]
pub fn audio_get_state(state: State<'_, AudioState>) -> Result<PlaybackState, String> {
    locked(&state, |e| e.state())
}

#[tauri::command]
pub fn audio_set_volume(state: State<'_, AudioState>, percent: u8) -> Result<bool, String> {
    locked(&state, |engine| engine.set_volume(percent))
}
