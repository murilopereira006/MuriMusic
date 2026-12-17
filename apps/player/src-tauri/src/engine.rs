//! Couples the queue state machine to an audio output. The queue is the single source of truth for
//! what should happen; after every command the engine translates the *difference* in state into
//! output calls, so the output never needs to know about queues, shuffle or repeat.

use crate::model::{PlaybackState, QueueEntry, QueueError, Repeat, Status};
use crate::queue::Queue;
use std::collections::HashMap;

/// What a platform output must be able to do. Implemented by the real rodio output and, in tests only,
/// by a recorder.
pub trait AudioOutput {
    fn set_volume(&mut self, percent: u8) -> bool;
    /// Replaces whatever is loaded. `play` says whether it should start immediately.
    fn load(&mut self, source: &str, position_ms: u64, play: bool);
    fn play(&mut self);
    fn pause(&mut self);
    fn seek(&mut self, position_ms: u64);
    fn stop(&mut self);
}

/// Feedback produced by the output on its own thread.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OutputEvent {
    Position(u64),
    Duration(u64),
    Buffering(bool),
    Ended,
    Error,
}

pub struct Engine<O: AudioOutput> {
    queue: Queue,
    output: O,
    sources: HashMap<String, String>,
    /// Entry currently loaded in the output (not the same as the queue's current after a skip).
    loaded: Option<String>,
}

impl<O: AudioOutput> Engine<O> {
    pub fn new(output: O, seed: u32) -> Self {
        Engine {
            queue: Queue::new(seed),
            output,
            sources: HashMap::new(),
            loaded: None,
        }
    }

    pub fn state(&self) -> PlaybackState {
        self.queue.state()
    }

    /// Registers where each entry can be played from (a local file path or an http(s) URL).
    pub fn set_sources(&mut self, sources: HashMap<String, String>) {
        self.sources.extend(sources);
    }

    pub fn load(
        &mut self,
        entries: Vec<QueueEntry>,
        start: &str,
        position_ms: u64,
    ) -> Result<(), QueueError> {
        self.run(|q| q.load(entries, start, position_ms))
    }

    pub fn set_volume(&mut self, percent: u8) -> bool {
        percent <= 100 && self.output.set_volume(percent)
    }

    pub fn play(&mut self) {
        let _ = self.run(|q| {
            q.play();
            Ok(())
        });
    }

    pub fn pause(&mut self) {
        let _ = self.run(|q| {
            q.pause();
            Ok(())
        });
    }

    pub fn stop(&mut self) {
        let _ = self.run(|q| {
            q.stop();
            Ok(())
        });
        self.output.seek(0);
    }

    pub fn seek(&mut self, position_ms: u64) {
        let before = self.queue.state().position_ms;
        let _ = self.run(|q| {
            q.seek(position_ms);
            Ok(())
        });
        let after = self.queue.state().position_ms;
        if after != before {
            self.output.seek(after);
        }
    }

    pub fn next(&mut self) {
        let _ = self.run(|q| {
            q.next();
            Ok(())
        });
    }

    pub fn previous(&mut self) {
        let before = self.queue.state().position_ms;
        let _ = self.run(|q| {
            q.previous();
            Ok(())
        });
        // "Previous" past the restart threshold seeks to zero inside the same entry.
        if self.queue.state().position_ms == 0 && before > 0 {
            self.output.seek(0);
        }
    }

    pub fn set_shuffle(&mut self, enabled: bool) {
        self.queue.set_shuffle(enabled);
    }

    pub fn set_repeat(&mut self, mode: Repeat) {
        self.queue.set_repeat(mode);
    }

    pub fn replace_queue(
        &mut self,
        entries: Vec<QueueEntry>,
        current: &str,
    ) -> Result<(), QueueError> {
        self.run(|q| q.replace_queue(entries, current))
    }

    pub fn add_to_end(&mut self, entries: Vec<QueueEntry>) -> Result<(), QueueError> {
        self.run(|q| q.add_to_end(entries))
    }

    pub fn play_next(&mut self, entries: Vec<QueueEntry>) -> Result<(), QueueError> {
        self.run(|q| q.play_next(entries))
    }

    pub fn move_entry(&mut self, entry_id: &str, to_index: usize) -> Result<(), QueueError> {
        self.run(|q| q.move_entry(entry_id, to_index))
    }

    pub fn remove(&mut self, entry_id: &str) -> Result<(), QueueError> {
        self.run(|q| q.remove(entry_id))
    }

    pub fn clear(&mut self) {
        let _ = self.run(|q| {
            q.clear();
            Ok(())
        });
    }

    /// Handles feedback from the output thread. Returns true when the visible state changed.
    pub fn on_event(&mut self, event: OutputEvent) -> bool {
        let before = self.queue.state().revision;
        match event {
            OutputEvent::Position(ms) => self.queue.report_position(ms),
            OutputEvent::Duration(ms) => self.queue.report_duration(ms),
            OutputEvent::Buffering(on) => self.queue.set_buffering(on),
            OutputEvent::Ended => {
                let prev = self.queue.state();
                self.queue.track_ended();
                self.sync_output(&prev);
            }
            OutputEvent::Error => {
                self.queue.report_error();
                self.loaded = None;
            }
        }
        self.queue.state().revision != before
    }

    fn run(
        &mut self,
        command: impl FnOnce(&mut Queue) -> Result<(), QueueError>,
    ) -> Result<(), QueueError> {
        let before = self.queue.state();
        command(&mut self.queue)?;
        self.sync_output(&before);
        Ok(())
    }

    /// Turns the change between two states into output calls.
    fn sync_output(&mut self, before: &PlaybackState) {
        let now = self.queue.state();
        let Some(current) = now.current_entry_id.clone() else {
            if self.loaded.take().is_some() {
                self.output.stop();
            }
            return;
        };
        let wants_play = matches!(
            now.status,
            Status::Playing | Status::Buffering | Status::Loading
        );
        let entry_changed = self.loaded.as_deref() != Some(current.as_str())
            || (before.current_entry_id != now.current_entry_id);
        if entry_changed || before.status == Status::Ended && wants_play {
            match self.sources.get(&current).cloned() {
                Some(source) => {
                    self.output.load(&source, now.position_ms, wants_play);
                    self.loaded = Some(current);
                }
                None => {
                    // No way to play this entry: say so instead of pretending to play.
                    self.loaded = None;
                    self.queue.report_error();
                }
            }
            return;
        }
        if before.status != now.status {
            match now.status {
                Status::Playing | Status::Buffering | Status::Loading => self.output.play(),
                Status::Paused => self.output.pause(),
                Status::Idle | Status::Ended | Status::Error => self.output.stop(),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;
    use std::rc::Rc;

    #[derive(Clone, Debug, PartialEq)]
    enum Call {
        Volume(u8),
        Load(String, u64, bool),
        Play,
        Pause,
        Seek(u64),
        Stop,
    }

    /// Test-only recorder of output calls.
    #[derive(Clone, Default)]
    struct Recorder(Rc<RefCell<Vec<Call>>>);

    impl Recorder {
        fn take(&self) -> Vec<Call> {
            std::mem::take(&mut self.0.borrow_mut())
        }
    }

    impl AudioOutput for Recorder {
        fn set_volume(&mut self, percent: u8) -> bool {
            self.0.borrow_mut().push(Call::Volume(percent));
            true
        }
        fn load(&mut self, source: &str, position_ms: u64, play: bool) {
            self.0
                .borrow_mut()
                .push(Call::Load(source.to_owned(), position_ms, play));
        }
        fn play(&mut self) {
            self.0.borrow_mut().push(Call::Play);
        }
        fn pause(&mut self) {
            self.0.borrow_mut().push(Call::Pause);
        }
        fn seek(&mut self, position_ms: u64) {
            self.0.borrow_mut().push(Call::Seek(position_ms));
        }
        fn stop(&mut self) {
            self.0.borrow_mut().push(Call::Stop);
        }
    }

    fn entry(id: &str) -> QueueEntry {
        QueueEntry {
            entry_id: id.into(),
            track: json!({"id": id, "durationMs": 60_000}),
        }
    }

    #[test]
    fn volume_reaches_output_without_restarting_track() {
        let (mut engine, rec) = engine();
        assert!(engine.set_volume(35));
        assert!(!engine.set_volume(101));
        assert_eq!(rec.take(), vec![Call::Volume(35)]);
    }
    fn engine() -> (Engine<Recorder>, Recorder) {
        let rec = Recorder::default();
        let mut e = Engine::new(rec.clone(), 7);
        e.set_sources(
            ["a", "b", "c"]
                .iter()
                .map(|id| ((*id).to_owned(), format!("/music/{id}.mp3")))
                .collect(),
        );
        e.load(vec![entry("a"), entry("b"), entry("c")], "a", 0)
            .unwrap();
        rec.take();
        (e, rec)
    }

    #[test]
    fn restoring_a_queue_loads_the_source_paused_at_the_saved_position() {
        let rec = Recorder::default();
        let mut e = Engine::new(rec.clone(), 1);
        e.set_sources([("a".to_owned(), "/music/a.mp3".to_owned())].into());
        e.load(vec![entry("a")], "a", 12_000).unwrap();
        assert_eq!(
            rec.take(),
            vec![Call::Load("/music/a.mp3".into(), 12_000, false)]
        );
    }

    #[test]
    fn play_and_pause_toggle_the_output_without_reloading() {
        let (mut e, rec) = engine();
        e.play();
        e.pause();
        assert_eq!(rec.take(), vec![Call::Play, Call::Pause]);
    }

    #[test]
    fn next_loads_the_following_source_and_keeps_playing() {
        let (mut e, rec) = engine();
        e.play();
        rec.take();
        e.next();
        assert_eq!(rec.take(), vec![Call::Load("/music/b.mp3".into(), 0, true)]);
    }

    #[test]
    fn natural_end_advances_to_the_next_entry() {
        let (mut e, rec) = engine();
        e.play();
        rec.take();
        assert!(e.on_event(OutputEvent::Ended));
        assert_eq!(e.state().current_entry_id.as_deref(), Some("b"));
        assert_eq!(rec.take(), vec![Call::Load("/music/b.mp3".into(), 0, true)]);
    }

    #[test]
    fn the_end_of_the_last_entry_stops_the_output() {
        let (mut e, rec) = engine();
        e.play();
        e.next();
        e.next();
        rec.take();
        e.on_event(OutputEvent::Ended);
        assert_eq!(e.state().status, Status::Ended);
        assert_eq!(rec.take(), vec![Call::Stop]);
    }

    #[test]
    fn seek_reaches_the_output_only_when_the_position_changes() {
        let (mut e, rec) = engine();
        e.seek(5_000);
        e.seek(5_000);
        assert_eq!(rec.take(), vec![Call::Seek(5_000)]);
    }

    #[test]
    fn previous_past_the_threshold_seeks_instead_of_reloading() {
        let (mut e, rec) = engine();
        e.play();
        e.on_event(OutputEvent::Position(10_000));
        rec.take();
        e.previous();
        assert_eq!(rec.take(), vec![Call::Seek(0)]);
        assert_eq!(e.state().current_entry_id.as_deref(), Some("a"));
    }

    #[test]
    fn position_events_update_state_without_touching_the_output() {
        let (mut e, rec) = engine();
        e.play();
        rec.take();
        assert!(e.on_event(OutputEvent::Position(1_000)));
        assert!(!e.on_event(OutputEvent::Position(1_000)));
        assert!(rec.take().is_empty());
        assert_eq!(e.state().position_ms, 1_000);
    }

    #[test]
    fn an_entry_without_a_source_is_an_error_not_silent_playback() {
        let rec = Recorder::default();
        let mut e = Engine::new(rec.clone(), 1);
        e.load(vec![entry("x")], "x", 0).unwrap();
        e.play();
        assert_eq!(e.state().status, Status::Error);
        assert!(rec.take().iter().all(|c| !matches!(c, Call::Play)));
    }

    #[test]
    fn output_errors_surface_and_the_next_skip_recovers() {
        let (mut e, rec) = engine();
        e.play();
        e.on_event(OutputEvent::Error);
        assert_eq!(e.state().status, Status::Error);
        rec.take();
        e.next();
        assert_eq!(e.state().status, Status::Playing);
        assert_eq!(rec.take(), vec![Call::Load("/music/b.mp3".into(), 0, true)]);
    }

    #[test]
    fn removing_the_playing_entry_switches_the_output_to_its_successor() {
        let (mut e, rec) = engine();
        e.play();
        rec.take();
        e.remove("a").unwrap();
        assert_eq!(rec.take(), vec![Call::Load("/music/b.mp3".into(), 0, true)]);
    }

    #[test]
    fn clearing_the_queue_stops_the_output() {
        let (mut e, rec) = engine();
        e.play();
        rec.take();
        e.clear();
        assert_eq!(rec.take(), vec![Call::Stop]);
        assert_eq!(e.state().status, Status::Idle);
    }

    #[test]
    fn playing_after_the_end_reloads_from_the_first_entry() {
        let (mut e, rec) = engine();
        e.play();
        e.next();
        e.next();
        e.on_event(OutputEvent::Ended);
        rec.take();
        e.play();
        assert_eq!(rec.take(), vec![Call::Load("/music/a.mp3".into(), 0, true)]);
    }
}
