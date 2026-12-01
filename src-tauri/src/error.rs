use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("path is not utf-8")]
    NonUtf8Path,

    #[error("invalid input: {0}")]
    Invalid(String),

    #[cfg_attr(any(target_os = "linux", target_os = "macos"), allow(dead_code))]
    #[error("not supported on this platform")]
    Unsupported,

    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
