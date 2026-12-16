//! Playback queue and state machine. A Rust port of `PlaybackMachine` (packages/audio): the TypeScript
//! model defines the semantics, this is the authority at runtime on desktop. Shuffle plays each entry
//! once per cycle, repeat modes, duplicate tracks, removal of the current entry, monotonic revision.

use crate::model::{PlaybackState, QueueEntry, QueueError, Repeat, Status};
use std::collections::HashSet;

/// "Previous" after this much playback restarts the track instead of going back.
pub const RESTART_THRESHOLD_MS: u64 = 3000;

/// Small deterministic PRNG (mulberry32), so shuffle orders are reproducible.
#[derive(Clone, Debug)]
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng(seed)
    }

    /// Uniform in [0, 1).
    pub fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    fn below(&mut self, n: usize) -> usize {
        ((self.next_f64() * n as f64) as usize).min(n.saturating_sub(1))
    }
}

fn shuffled(items: &[String], rng: &mut Rng) -> Vec<String> {
    let mut out = items.to_vec();
    for i in (1..out.len()).rev() {
        let j = rng.below(i + 1);
        out.swap(i, j);
    }
    out
}

fn is_active(status: Status) -> bool {
    matches!(
        status,
        Status::Playing | Status::Buffering | Status::Loading
    )
}

fn has_duplicates(entries: &[QueueEntry]) -> bool {
    let ids: HashSet<&str> = entries.iter().map(|e| e.entry_id.as_str()).collect();
    ids.len() != entries.len()
}

#[derive(Debug)]
pub struct Queue {
    queue: Vec<QueueEntry>,
    order: Vec<String>,
    current: Option<String>,
    position_ms: u64,
    duration_ms: Option<u64>,
    status: Status,
    shuffle: bool,
    repeat: Repeat,
    revision: u64,
    rng: Rng,
}

impl Queue {
    pub fn new(seed: u32) -> Self {
        Queue {
            queue: Vec::new(),
            order: Vec::new(),
            current: None,
            position_ms: 0,
            duration_ms: None,
            status: Status::Idle,
            shuffle: false,
            repeat: Repeat::Off,
            revision: 0,
            rng: Rng::new(seed),
        }
    }

    pub fn state(&self) -> PlaybackState {
        PlaybackState {
            queue: self.queue.clone(),
            current_entry_id: self.current.clone(),
            position_ms: self.position_ms,
            duration_ms: self.duration_ms,
            status: self.status,
            shuffle: self.shuffle,
            repeat: self.repeat,
            revision: self.revision,
        }
    }

    pub fn order(&self) -> &[String] {
        &self.order
    }

    pub fn current_entry(&self) -> Option<&QueueEntry> {
        let id = self.current.as_ref()?;
        self.queue.iter().find(|e| &e.entry_id == id)
    }

    // ---- commands -----------------------------------------------------------------------------

    /// Loads a queue paused at `position_ms`. There is never an autoplay after a restore.
    pub fn load(
        &mut self,
        entries: Vec<QueueEntry>,
        start_entry_id: &str,
        position_ms: u64,
    ) -> Result<(), QueueError> {
        if has_duplicates(&entries) {
            return Err(QueueError::InvalidInput("entries"));
        }
        if !entries.iter().any(|e| e.entry_id == start_entry_id) {
            return Err(QueueError::InvalidInput("startEntryId"));
        }
        self.queue = entries;
        self.current = Some(start_entry_id.to_owned());
        self.rebuild_order();
        self.duration_ms = self.current_duration();
        self.position_ms = self.clamp(position_ms);
        self.status = Status::Paused;
        self.commit();
        Ok(())
    }

    pub fn play(&mut self) {
        let Some(current) = self.current.clone() else {
            return;
        };
        if self.status == Status::Ended {
            let first = self.order.first().cloned().unwrap_or(current);
            self.go_to(&first, Status::Playing);
            return;
        }
        if is_active(self.status) {
            return;
        }
        self.status = Status::Playing;
        self.commit();
    }

    pub fn pause(&mut self) {
        if !is_active(self.status) {
            return;
        }
        self.status = Status::Paused;
        self.commit();
    }

    pub fn stop(&mut self) {
        if self.current.is_none() {
            return;
        }
        self.position_ms = 0;
        self.status = Status::Paused;
        self.commit();
    }

    pub fn seek(&mut self, position_ms: u64) {
        if self.current.is_none() {
            return;
        }
        let next = self.clamp(position_ms);
        if next == self.position_ms {
            return;
        }
        self.position_ms = next;
        self.commit();
    }

    pub fn next(&mut self) {
        if self.current.is_some() {
            self.advance(true);
        }
    }

    pub fn previous(&mut self) {
        let Some(current) = self.current.clone() else {
            return;
        };
        if self.position_ms > RESTART_THRESHOLD_MS {
            self.seek(0);
            return;
        }
        let index = self.current_order_index();
        let before = index
            .and_then(|i| i.checked_sub(1))
            .and_then(|i| self.order.get(i).cloned());
        if let Some(id) = before {
            let status = self.resume_status();
            self.go_to(&id, status);
        } else if self.repeat == Repeat::Queue {
            let last = self.order.last().cloned().unwrap_or(current);
            let status = self.resume_status();
            self.go_to(&last, status);
        } else {
            self.seek(0);
        }
    }

    pub fn set_shuffle(&mut self, enabled: bool) {
        if enabled == self.shuffle {
            return;
        }
        self.shuffle = enabled;
        self.rebuild_order();
        self.commit();
    }

    pub fn set_repeat(&mut self, mode: Repeat) {
        if mode == self.repeat {
            return;
        }
        self.repeat = mode;
        self.commit();
    }

    pub fn add_to_end(&mut self, entries: Vec<QueueEntry>) -> Result<(), QueueError> {
        if self.collides(&entries) {
            return Err(QueueError::InvalidInput("entries"));
        }
        if entries.is_empty() {
            return Ok(());
        }
        for entry in &entries {
            self.queue.push(entry.clone());
            self.insert_into_order(&entry.entry_id);
        }
        self.ensure_current();
        self.commit();
        Ok(())
    }

    pub fn play_next(&mut self, entries: Vec<QueueEntry>) -> Result<(), QueueError> {
        if self.collides(&entries) {
            return Err(QueueError::InvalidInput("entries"));
        }
        if entries.is_empty() {
            return Ok(());
        }
        let queue_index = self
            .queue
            .iter()
            .position(|e| Some(&e.entry_id) == self.current.as_ref())
            .map_or(0, |i| i + 1);
        let mut order_index = self.current_order_index().map_or(0, |i| i + 1);
        for (offset, entry) in entries.iter().enumerate() {
            self.queue.insert(queue_index + offset, entry.clone());
            self.order.insert(order_index, entry.entry_id.clone());
            order_index += 1;
        }
        if !self.shuffle {
            self.order = self.queue.iter().map(|e| e.entry_id.clone()).collect();
        }
        self.ensure_current();
        self.commit();
        Ok(())
    }

    pub fn move_entry(&mut self, entry_id: &str, to_index: usize) -> Result<(), QueueError> {
        let from = self
            .queue
            .iter()
            .position(|e| e.entry_id == entry_id)
            .ok_or(QueueError::NotFound)?;
        let moving = self.queue.remove(from);
        self.queue.insert(to_index.min(self.queue.len()), moving);
        if !self.shuffle {
            self.order = self.queue.iter().map(|e| e.entry_id.clone()).collect();
        }
        self.commit();
        Ok(())
    }

    pub fn remove(&mut self, entry_id: &str) -> Result<(), QueueError> {
        if !self.queue.iter().any(|e| e.entry_id == entry_id) {
            return Err(QueueError::NotFound);
        }
        let was_current = self.current.as_deref() == Some(entry_id);
        let order_index = self.order.iter().position(|id| id == entry_id);
        let status = self.resume_status();
        self.queue.retain(|e| e.entry_id != entry_id);
        self.order.retain(|id| id != entry_id);
        if self.queue.is_empty() {
            self.reset();
        } else if was_current {
            let successor = order_index.and_then(|i| self.order.get(i).cloned());
            if let Some(next) = successor {
                self.go_to(&next, status);
                return Ok(());
            }
            self.current = self.order.last().cloned();
            self.duration_ms = self.current_duration();
            self.position_ms = self.duration_ms.unwrap_or(0);
            self.status = Status::Ended;
        }
        self.commit();
        Ok(())
    }

    pub fn clear(&mut self) {
        if self.queue.is_empty() && self.status == Status::Idle {
            return;
        }
        self.queue.clear();
        self.order.clear();
        self.reset();
        self.commit();
    }

    pub fn replace_queue(
        &mut self,
        entries: Vec<QueueEntry>,
        current_entry_id: &str,
    ) -> Result<(), QueueError> {
        if has_duplicates(&entries) {
            return Err(QueueError::InvalidInput("entries"));
        }
        if !entries.iter().any(|e| e.entry_id == current_entry_id) {
            return Err(QueueError::InvalidInput("currentEntryId"));
        }
        let same_current = self.current.as_deref() == Some(current_entry_id);
        self.queue = entries;
        self.current = Some(current_entry_id.to_owned());
        self.rebuild_order();
        self.duration_ms = self.current_duration();
        if !same_current {
            self.position_ms = 0;
        }
        if matches!(self.status, Status::Idle | Status::Ended) {
            self.status = Status::Paused;
        }
        self.commit();
        Ok(())
    }

    // ---- feedback from the audio output --------------------------------------------------------

    /// The output finished the current entry on its own.
    pub fn track_ended(&mut self) {
        if self.current.is_some() {
            self.advance(false);
        }
    }

    pub fn set_buffering(&mut self, buffering: bool) {
        match (buffering, self.status) {
            (true, Status::Playing) => self.status = Status::Buffering,
            (false, Status::Buffering) => self.status = Status::Playing,
            _ => return,
        }
        self.commit();
    }

    pub fn report_position(&mut self, position_ms: u64) {
        if self.current.is_none() || position_ms == self.position_ms {
            return;
        }
        self.position_ms = position_ms;
        self.commit();
    }

    pub fn report_duration(&mut self, duration_ms: u64) {
        if self.current.is_none() || self.duration_ms == Some(duration_ms) {
            return;
        }
        self.duration_ms = Some(duration_ms);
        self.commit();
    }

    pub fn report_error(&mut self) {
        if self.current.is_none() {
            return;
        }
        self.status = Status::Error;
        self.commit();
    }

    // ---- internals ----------------------------------------------------------------------------

    fn advance(&mut self, manual: bool) {
        let Some(current) = self.current.clone() else {
            return;
        };
        if self.repeat == Repeat::Track && !manual {
            self.go_to(&current, Status::Playing);
            return;
        }
        let following = self
            .current_order_index()
            .and_then(|i| self.order.get(i + 1).cloned());
        if let Some(next) = following {
            let status = self.resume_status();
            self.go_to(&next, status);
            return;
        }
        if self.repeat == Repeat::Queue {
            self.start_new_cycle(&current);
            return;
        }
        self.position_ms = self.duration_ms.unwrap_or(self.position_ms);
        self.status = Status::Ended;
        self.commit();
    }

    fn start_new_cycle(&mut self, last: &str) {
        let all: Vec<String> = self.queue.iter().map(|e| e.entry_id.clone()).collect();
        let mut next = if self.shuffle {
            shuffled(&all, &mut self.rng)
        } else {
            all
        };
        if self.shuffle && next.len() > 1 && next.first().map(String::as_str) == Some(last) {
            let first = next.remove(0);
            next.push(first);
        }
        let start = next.first().cloned().unwrap_or_else(|| last.to_owned());
        self.order = next;
        let status = self.resume_status();
        self.go_to(&start, status);
    }

    fn go_to(&mut self, entry_id: &str, status: Status) {
        self.current = Some(entry_id.to_owned());
        self.position_ms = 0;
        self.duration_ms = self.current_duration();
        self.status = status;
        self.commit();
    }

    /// Playback continues after a skip when it was running (or failed); a paused queue stays paused.
    fn resume_status(&self) -> Status {
        if is_active(self.status) || self.status == Status::Error {
            Status::Playing
        } else {
            Status::Paused
        }
    }

    fn current_order_index(&self) -> Option<usize> {
        let id = self.current.as_ref()?;
        self.order.iter().position(|o| o == id)
    }

    fn current_duration(&self) -> Option<u64> {
        self.current_entry().and_then(QueueEntry::duration_ms)
    }

    fn clamp(&self, position_ms: u64) -> u64 {
        position_ms.min(self.duration_ms.unwrap_or(u64::MAX))
    }

    fn rebuild_order(&mut self) {
        let all: Vec<String> = self.queue.iter().map(|e| e.entry_id.clone()).collect();
        if !self.shuffle {
            self.order = all;
            return;
        }
        match self.current.clone() {
            None => self.order = shuffled(&all, &mut self.rng),
            Some(current) => {
                let rest: Vec<String> = all.into_iter().filter(|id| *id != current).collect();
                let mut order = vec![current];
                order.extend(shuffled(&rest, &mut self.rng));
                self.order = order;
            }
        }
    }

    fn insert_into_order(&mut self, entry_id: &str) {
        if !self.shuffle {
            self.order = self.queue.iter().map(|e| e.entry_id.clone()).collect();
            return;
        }
        let start = self.current_order_index().map_or(0, |i| i + 1);
        let span = self.order.len() - start + 1;
        let slot = start + ((self.rng.next_f64() * span as f64) as usize).min(span - 1);
        self.order.insert(slot, entry_id.to_owned());
    }

    fn ensure_current(&mut self) {
        if self.current.is_some() {
            return;
        }
        self.current = self
            .order
            .first()
            .cloned()
            .or_else(|| self.queue.first().map(|e| e.entry_id.clone()));
        self.duration_ms = self.current_duration();
        self.position_ms = 0;
        self.status = if self.current.is_none() {
            Status::Idle
        } else {
            Status::Paused
        };
    }

    fn collides(&self, entries: &[QueueEntry]) -> bool {
        let known: HashSet<&str> = self.queue.iter().map(|e| e.entry_id.as_str()).collect();
        has_duplicates(entries) || entries.iter().any(|e| known.contains(e.entry_id.as_str()))
    }

    fn reset(&mut self) {
        self.current = None;
        self.position_ms = 0;
        self.duration_ms = None;
        self.status = Status::Idle;
    }

    fn commit(&mut self) {
        self.revision += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn entry(id: &str, duration: Option<u64>) -> QueueEntry {
        let track = match duration {
            Some(ms) => json!({"id": id, "title": id, "artist": "x", "durationMs": ms}),
            None => json!({"id": id, "title": id, "artist": "x"}),
        };
        QueueEntry {
            entry_id: id.to_owned(),
            track,
        }
    }

    fn three() -> Vec<QueueEntry> {
        vec![
            entry("a", Some(10_000)),
            entry("b", Some(20_000)),
            entry("c", Some(30_000)),
        ]
    }

    fn loaded() -> Queue {
        let mut q = Queue::new(1);
        q.load(three(), "a", 0).expect("load");
        q
    }

    #[test]
    fn rng_matches_the_typescript_mulberry32_sequence() {
        // First values of createRng(1) in packages/audio/src/rng.ts.
        let mut rng = Rng::new(1);
        let got: Vec<u32> = (0..3)
            .map(|_| (rng.next_f64() * 4_294_967_296.0) as u32)
            .collect();
        assert_eq!(got, vec![2_693_262_067, 11_749_833, 2_265_367_787]);
    }

    #[test]
    fn load_starts_paused_and_clamps_the_position() {
        let mut q = Queue::new(1);
        q.load(three(), "b", 99_999).unwrap();
        let s = q.state();
        assert_eq!(s.status, Status::Paused);
        assert_eq!(s.current_entry_id.as_deref(), Some("b"));
        assert_eq!(s.position_ms, 20_000);
        assert_eq!(s.duration_ms, Some(20_000));
    }

    #[test]
    fn load_rejects_duplicates_and_unknown_start() {
        let mut q = Queue::new(1);
        let dup = vec![entry("a", None), entry("a", None)];
        assert_eq!(
            q.load(dup, "a", 0),
            Err(QueueError::InvalidInput("entries"))
        );
        assert_eq!(
            q.load(three(), "zzz", 0),
            Err(QueueError::InvalidInput("startEntryId"))
        );
        assert_eq!(q.state().status, Status::Idle);
    }

    #[test]
    fn revision_increases_on_every_change_and_not_on_noops() {
        let mut q = loaded();
        let r0 = q.state().revision;
        q.play();
        let r1 = q.state().revision;
        assert!(r1 > r0);
        q.play();
        assert_eq!(q.state().revision, r1, "playing twice is a no-op");
        q.seek(5_000);
        assert!(q.state().revision > r1);
    }

    #[test]
    fn next_moves_forward_and_ends_at_the_last_entry() {
        let mut q = loaded();
        q.play();
        q.next();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("b"));
        assert_eq!(q.state().status, Status::Playing);
        q.next();
        q.next();
        let s = q.state();
        assert_eq!(s.current_entry_id.as_deref(), Some("c"));
        assert_eq!(s.status, Status::Ended);
        assert_eq!(s.position_ms, 30_000);
    }

    #[test]
    fn a_paused_queue_stays_paused_after_skipping() {
        let mut q = loaded();
        q.next();
        assert_eq!(q.state().status, Status::Paused);
    }

    #[test]
    fn previous_restarts_after_three_seconds_otherwise_goes_back() {
        let mut q = loaded();
        q.next();
        q.seek(4_000);
        q.previous();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("b"));
        assert_eq!(q.state().position_ms, 0);
        q.previous();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("a"));
        q.previous();
        assert_eq!(
            q.state().current_entry_id.as_deref(),
            Some("a"),
            "first entry restarts"
        );
    }

    #[test]
    fn previous_wraps_with_repeat_queue() {
        let mut q = loaded();
        q.set_repeat(Repeat::Queue);
        q.previous();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("c"));
    }

    #[test]
    fn repeat_track_replays_on_natural_end_but_not_on_manual_next() {
        let mut q = loaded();
        q.play();
        q.set_repeat(Repeat::Track);
        q.track_ended();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("a"));
        assert_eq!(q.state().status, Status::Playing);
        q.next();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("b"));
    }

    #[test]
    fn repeat_queue_starts_a_new_cycle() {
        let mut q = loaded();
        q.play();
        q.set_repeat(Repeat::Queue);
        q.next();
        q.next();
        q.next();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("a"));
        assert_eq!(q.state().status, Status::Playing);
    }

    #[test]
    fn shuffle_plays_every_entry_exactly_once_per_cycle_starting_with_the_current() {
        let entries: Vec<QueueEntry> = (0..12)
            .map(|i| entry(&format!("e{i}"), Some(1_000)))
            .collect();
        let mut q = Queue::new(42);
        q.load(entries, "e3", 0).unwrap();
        q.set_shuffle(true);
        let order = q.order().to_vec();
        assert_eq!(order[0], "e3");
        let mut sorted = order.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), 12);
        q.play();
        let mut seen = vec![q.state().current_entry_id.unwrap()];
        for _ in 0..11 {
            q.next();
            seen.push(q.state().current_entry_id.unwrap());
        }
        assert_eq!(seen, order);
    }

    #[test]
    fn shuffled_new_cycle_never_repeats_the_last_entry_first() {
        let entries: Vec<QueueEntry> = (0..4)
            .map(|i| entry(&format!("e{i}"), Some(1_000)))
            .collect();
        for seed in 0..50 {
            let mut q = Queue::new(seed);
            q.load(entries.clone(), "e0", 0).unwrap();
            q.set_shuffle(true);
            q.set_repeat(Repeat::Queue);
            q.play();
            for _ in 0..3 {
                q.next();
            }
            let last = q.state().current_entry_id.unwrap();
            q.next();
            assert_ne!(q.state().current_entry_id.unwrap(), last, "seed {seed}");
        }
    }

    #[test]
    fn the_same_track_may_appear_twice_as_separate_entries() {
        let mut q = Queue::new(1);
        let twice = vec![
            QueueEntry {
                entry_id: "x1".into(),
                track: json!({"id": "t", "durationMs": 1000}),
            },
            QueueEntry {
                entry_id: "x2".into(),
                track: json!({"id": "t", "durationMs": 1000}),
            },
        ];
        q.load(twice, "x1", 0).unwrap();
        q.next();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("x2"));
    }

    #[test]
    fn add_to_end_and_play_next_keep_the_current_entry() {
        let mut q = loaded();
        q.add_to_end(vec![entry("d", Some(1_000))]).unwrap();
        q.play_next(vec![entry("n1", Some(1)), entry("n2", Some(1))])
            .unwrap();
        let ids: Vec<String> = q.state().queue.iter().map(|e| e.entry_id.clone()).collect();
        assert_eq!(ids, ["a", "n1", "n2", "b", "c", "d"]);
        assert_eq!(q.state().current_entry_id.as_deref(), Some("a"));
        q.next();
        assert_eq!(q.state().current_entry_id.as_deref(), Some("n1"));
    }

    #[test]
    fn colliding_entry_ids_are_rejected_without_changing_the_queue() {
        let mut q = loaded();
        assert!(q.add_to_end(vec![entry("a", None)]).is_err());
        assert!(q
            .play_next(vec![entry("z", None), entry("z", None)])
            .is_err());
        assert_eq!(q.state().queue.len(), 3);
    }

    #[test]
    fn adding_to_an_empty_queue_selects_the_first_entry_paused() {
        let mut q = Queue::new(1);
        q.add_to_end(vec![entry("a", Some(5))]).unwrap();
        let s = q.state();
        assert_eq!(s.current_entry_id.as_deref(), Some("a"));
        assert_eq!(s.status, Status::Paused);
    }

    #[test]
    fn move_reorders_and_reports_missing_entries() {
        let mut q = loaded();
        q.move_entry("c", 0).unwrap();
        let ids: Vec<String> = q.state().queue.iter().map(|e| e.entry_id.clone()).collect();
        assert_eq!(ids, ["c", "a", "b"]);
        assert_eq!(q.move_entry("nope", 0), Err(QueueError::NotFound));
        q.move_entry("c", 99).unwrap();
        assert_eq!(q.state().queue.last().unwrap().entry_id, "c");
    }

    #[test]
    fn removing_the_current_entry_continues_with_its_successor() {
        let mut q = loaded();
        q.play();
        q.remove("a").unwrap();
        let s = q.state();
        assert_eq!(s.current_entry_id.as_deref(), Some("b"));
        assert_eq!(s.status, Status::Playing);
        assert_eq!(s.position_ms, 0);
    }

    #[test]
    fn removing_the_last_current_entry_ends_playback_on_the_new_last() {
        let mut q = loaded();
        q.next();
        q.next();
        q.remove("c").unwrap();
        let s = q.state();
        assert_eq!(s.current_entry_id.as_deref(), Some("b"));
        assert_eq!(s.status, Status::Ended);
    }

    #[test]
    fn removing_everything_resets_to_idle() {
        let mut q = loaded();
        for id in ["a", "b", "c"] {
            q.remove(id).unwrap();
        }
        let s = q.state();
        assert_eq!(s.status, Status::Idle);
        assert_eq!(s.current_entry_id, None);
        assert_eq!(q.remove("a"), Err(QueueError::NotFound));
    }

    #[test]
    fn clear_empties_the_queue_and_is_idempotent() {
        let mut q = loaded();
        q.clear();
        let r = q.state().revision;
        q.clear();
        assert_eq!(q.state().revision, r);
        assert_eq!(q.state().status, Status::Idle);
    }

    #[test]
    fn replace_queue_keeps_the_position_only_for_the_same_current_entry() {
        let mut q = loaded();
        q.play();
        q.seek(7_000);
        q.replace_queue(three(), "a").unwrap();
        assert_eq!(q.state().position_ms, 7_000);
        q.replace_queue(three(), "b").unwrap();
        assert_eq!(q.state().position_ms, 0);
        assert!(q.replace_queue(three(), "zzz").is_err());
    }

    #[test]
    fn play_after_the_end_restarts_from_the_first_entry() {
        let mut q = loaded();
        q.next();
        q.next();
        q.next();
        assert_eq!(q.state().status, Status::Ended);
        q.play();
        let s = q.state();
        assert_eq!(s.current_entry_id.as_deref(), Some("a"));
        assert_eq!(s.status, Status::Playing);
    }

    #[test]
    fn engine_feedback_updates_buffering_position_duration_and_error() {
        let mut q = loaded();
        q.play();
        q.set_buffering(true);
        assert_eq!(q.state().status, Status::Buffering);
        q.set_buffering(false);
        assert_eq!(q.state().status, Status::Playing);
        q.report_position(1_234);
        q.report_duration(9_999);
        assert_eq!(q.state().position_ms, 1_234);
        assert_eq!(q.state().duration_ms, Some(9_999));
        q.report_error();
        assert_eq!(q.state().status, Status::Error);
        q.next();
        assert_eq!(
            q.state().status,
            Status::Playing,
            "a failed track skips forward and keeps playing"
        );
    }

    #[test]
    fn state_serializes_to_the_typescript_wire_format() {
        let mut q = loaded();
        q.play();
        let v = serde_json::to_value(q.state()).unwrap();
        assert_eq!(v["status"], "playing");
        assert_eq!(v["repeat"], "off");
        assert_eq!(v["currentEntryId"], "a");
        assert_eq!(v["queue"][0]["entryId"], "a");
        assert_eq!(v["queue"][0]["track"]["durationMs"], 10_000);
        assert!(v["durationMs"].is_number() && v["revision"].is_number());
    }
}
