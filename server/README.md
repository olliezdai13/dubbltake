# dubbltake.io signaling server

A minimal FastAPI app whose only job is brokering WebRTC connections
between peers (offer/answer/ICE exchange). It never touches game state,
recordings, or any other user content.

## Run locally

```bash
cd server
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
uvicorn app.main:app --reload
```
