use std::net::SocketAddr;

use anyhow::{anyhow, Context, Result};
use axum::{routing::post, Router};
use tokio::net::TcpListener;
use tracing::{error, info, warn};

use crate::{handler, sse, state::McpState};

pub struct McpHttpServer;

impl McpHttpServer {
    pub async fn start(state: McpState) -> Result<u16> {
        let mut last_error = None;

        for port in 3765..=3768 {
            let addr = SocketAddr::from(([127, 0, 0, 1], port));
            match TcpListener::bind(addr).await {
                Ok(listener) => {
                    let router = Router::new()
                        .route("/mcp", post(handler::handle_post).get(sse::handle_sse))
                        .with_state(state.clone());

                    info!(port, "embedded MCP HTTP server started");

                    tokio::spawn(async move {
                        if let Err(err) = axum::serve(listener, router).await {
                            error!(error = %err, "embedded MCP HTTP server exited unexpectedly");
                        }
                    });

                    return Ok(port);
                }
                Err(err) => {
                    warn!(port, error = %err, "failed to bind MCP server port");
                    last_error = Some(err);
                }
            }
        }

        Err(anyhow!("failed to bind MCP server on 127.0.0.1:3765-3768")).with_context(|| {
            match last_error {
                Some(err) => format!("last bind error: {err}"),
                None => "no bind attempts were made".to_string(),
            }
        })
    }
}
