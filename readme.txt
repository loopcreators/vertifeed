=== VertiFeed - Vertical Media Gallery ===
Contributors: loopcreators
Tags: video, gallery, gutenberg, vertical, swipe
Requires at least: 6.5
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.1.1
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Show Media Library videos as a gallery grid; click a thumbnail to open a fullscreen vertical swipe player.

== Description ==

VertiFeed is a short-form vertical video gallery for WordPress. Add 9:16 (or square / 4:5) clips from the Media Library, show them as a thumbnail grid, and let visitors open a fullscreen player they swipe or scroll through.

This is not a TikTok, Instagram, or YouTube embed. Videos stay on your site. Use it when you want that short-form, swipe-between-clips experience with files you host yourself.

**VertiFeed Gallery** — A container block that displays videos as a responsive gallery grid of poster thumbnails. Clicking a thumbnail opens a fullscreen overlay with a vertical swipe video player.

**VertiFeed Video** — A child block for adding individual videos from the Media Library.

= Features =

* Short-form 9:16, 1:1, or 4:5 tiles (no autoplay on the page)
* Fullscreen overlay player opens on click, starting at the chosen video
* Vertical swipe, scroll, and keyboard navigation; close with Esc or the X button
* Seekable progress bar; Space or K to play/pause
* Shareable deep links to a specific video
* Self-hosted videos from the WordPress Media Library
* Muted autoplay inside the overlay with tap-to-play/pause
* Optional title and description overlay per video
* Configurable columns, gap, aspect ratio, loop, progress bar, and mute toggle
* Built with the WordPress Interactivity API and block.json

== Installation ==

1. Upload the `vertifeed` folder to `/wp-content/plugins/`
2. Activate the plugin through the 'Plugins' menu in WordPress
3. Insert a **VertiFeed Gallery** block in the block editor
4. Add **VertiFeed Video** blocks inside and select videos from the Media Library

== Frequently Asked Questions ==

= What video formats are supported? =

Any format supported by the WordPress Media Library and the visitor's browser (typically MP4 and WebM).

= Can I use YouTube, Vimeo, TikTok, or YouTube Shorts? =

No. VertiFeed plays self-hosted Media Library videos only (typically MP4 and WebM). It does not embed TikTok, Instagram, or YouTube. If you want a short-form vertical swipe gallery using your own files, that is what this plugin does.

= How do I link to a specific video? =

Opening a video updates the page URL to a hash like `#vf-a1b2c3d4-1` (the number is 1-based). Share that URL to open the same gallery at that video.

== Development ==

Source code and build tools are in the public repository:
https://github.com/loopcreators/vertifeed

This plugin is built with `@wordpress/scripts`. To regenerate the compiled files in `build/`:

1. Install dependencies: `yarn install`
2. Build assets: `yarn run build`

== Screenshots ==

1. VertiFeed Gallery grid of vertical video thumbnails in the block editor.
2. Fullscreen vertical swipe player opens over the gallery on thumbnail click.

== Changelog ==

= 1.1.1 =
* Confirmed compatibility with WordPress 7.2.

= 1.1.0 =
* Lazy-load overlay videos so only the active video and its neighbors fetch.
* Seekable progress bar; Space and K play/pause.
* Shareable hash deep links to a specific video.

= 1.0.2 =
* Confirmed compatibility with WordPress 7.1.

= 1.0.1 =
* Updated VertiFeed branding across plugin assets, block icons, and overlay mark.
* Renamed plugin display name to VertiFeed - Vertical Media Gallery.

= 1.0.0 =
* Initial release.
* Gallery grid of poster thumbnails with fullscreen overlay player.
* Video child block for Media Library videos.
* Columns, gap, tile aspect ratio, and player controls.
* Multi-select videos from the Media Library.
