# Security

## Reporting a problem

Please don't open a public issue for a security problem.

- Use **Report a vulnerability** on this repository's Security tab (GitHub private vulnerability reporting), or
- email **hello@xstate.com** with "Security" in the subject.

Say what you found, how to reproduce it and what it lets someone do. Problems in the xstate service itself (the API,
the apps, mail handling) are welcome at the same address.

## What the script can and can't do

- It only sends to `/v1/collect` on the address it was loaded from. It loads no other scripts and makes no other
  requests.
- The publishable key it carries can add visitors and events, never read them.
- `identify` with a user id is only trusted by the API when it carries a `userHash` made on the site's server with
  its secret key. Anyone can call `identify` from a browser console; without a valid hash the user id is ignored.
- An email click id (`?xs_c=`) is signed by the API and checked there. The script only passes it along, and takes it
  out of the address bar so it isn't shared or bookmarked.
- It reads nothing from the page beyond the address, title, referrer, scroll position and the target of clicked links.

## What happens to what it sends

What the API keeps, for how long, and how to delete it is in the
[xstate privacy docs](https://xstate.com/docs/analytics#privacy) and [security overview](https://xstate.com/docs/security).
That code is part of the xstate service and is not in this repository.

## The served file

`https://api.xstate.com/js/xstate.js` is `dist/xstate.min.js` from this repository, with the fallback address
`https://api.xstate.com` replaced by the address of the API serving it. The version is in every event
(`context.library.version`) and at the top of the file.
