//! Wire types shared with the TypeScript `AudioEngine` port (`packages/audio/src/audio-engine.ts`).
//! Field names are camelCase so the JSON is identical to `PlaybackState` and `QueueEntry`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A queue occurrence. `track` is kept as opaque JSON so fields the engine does not need survive a round trip.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueEntry {
    pub entry_id: String,
    pub track: Value,
}

impl QueueEntry {
    pub fn duration_ms(&self) -> Option<u64> {
        self.track.get("durationMs").and_then(Value::as_u64)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Repeat {
    Off,
    Track,
    Queue,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Idle,
    Loading,
    Playing,
    Paused,
    Buffering,
    Ended,
    Error,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackState {
    pub queue: Vec<QueueEntry>,
    pub current_entry_id: Option<String>,
    pub position_ms: u64,
    pub duration_ms: Option<u64>,
    pub status: Status,
    pub shuffle: bool,
    pub repeat: Repeat,
    pub revision: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum QueueError {
    InvalidInput(&'static str),
    NotFound,
}

impl std::fmt::Display for QueueError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            QueueError::InvalidInput(field) => write!(f, "invalid input: {field}"),
            QueueError::NotFound => write!(f, "not found"),
        }
    }
}

impl std::error::Error for QueueError {}
