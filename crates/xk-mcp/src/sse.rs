use std::{convert::Infallible, time::Duration};

use axum::response::sse::{KeepAlive, Sse};
use futures_util::stream;

pub async fn handle_sse(
) -> Sse<impl futures_util::Stream<Item = Result<axum::response::sse::Event, Infallible>>> {
    Sse::new(stream::pending()).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )
}
