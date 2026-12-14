# Changelog

Versions match `context.library.version` in every event.

## 2.2.0

Same behaviour as the 2.2.0 served before: the readable source replaces a
hand-minified copy, and the built file is about 10% smaller.

It is the first version with public source. What 2.2.0 and earlier versions added:

- **2.2.0**: `?xs_c=` email click ids, taken out of the address bar and sent in an identify.
- **2.1.0**: the visitor id moved to a first-party cookie on the site's top domain, shared with subdomains;
  `cookie: false` to keep local storage only.
- **2.0.0**: visits, UTM tags, ad click ids and referrers, screen and time zone, time on page and scroll depth,
  outbound link clicks.
