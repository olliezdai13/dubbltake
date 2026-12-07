# Security

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Use GitHub's private vulnerability reporting: on the repository's **Security** tab, choose **Report a vulnerability**.

Include what you found, how to reproduce it, and what an attacker could do with it. You'll get a reply as soon as possible, and a fix will be worked out with you before anything is made public.

## What's in scope

dubbltake runs almost entirely in the browser, with players connected directly to each other. Things we especially want to hear about:

- A way for a player to crash, take over or cheat in someone else's room through the messages or files they send.
- A way for user content (recordings, names, chat, scenes) to reach a server or a third party.
- A way to run code or load content in another player's browser, for example through a crafted `.dubbl` file.

Note that players in the same room can see each other's IP addresses. That's a known part of the peer-to-peer design, and players are told about it in the game.
