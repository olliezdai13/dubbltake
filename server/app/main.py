"""dubbltake.io signaling server.

Brokers WebRTC peer connections only (offers, answers, ICE candidates).
It never sees game state, recordings, or any other user content; all of
that travels peer-to-peer once a connection is established.
"""

from fastapi import FastAPI

app = FastAPI(title="dubbltake.io Signaling Server")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
