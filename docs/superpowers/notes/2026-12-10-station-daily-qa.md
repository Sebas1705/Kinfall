# Station daily challenge: QA note

Date: 2026-12-10. Branch `feat/station-daily`.

## Automated

- Core: date and code rules (30 years of dates against the platform calendar), slot and attempts (damaged and blocked storage), controller, panel, card in both languages, and the `steady` bot surviving 90% or more of 500 dates.
- Web (local Microsoft Edge): flows, refused codes, a damaged daily save, axe on the panel and end screen, and fit of the panel, plan, report and end at the console budget edges in Spanish and English at 100% and 150% text.
- Android (Jest): the route's flows, one share per press, the fallback layout and arithmetic fit proofs of the end screen.

## Not checked

- A physical phone and the Android emulator: the Android screens were run in Jest only.
- The system share sheet (web and Android) with a real target.
- TalkBack speech, VoiceOver and Maestro.
- Typing a code with the on-screen keyboard open on a small phone.

## Known limits

- The date is the device's clock: a changed clock opens another day. There is nothing to protect without a server.
- On Android, going to the daily and back re-reads the campaign slot; with blocked storage the campaign restarts, as it does when the route is left and re-entered.
- On Android the panel's button column can scroll on a short landscape window.
