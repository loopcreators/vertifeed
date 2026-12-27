<?php
/**
 * VertiFeed Gallery block render callback.
 *
 * @package VertiFeed
 *
 * @var array    $attributes Block attributes.
 * @var string   $content    Block inner content.
 * @var WP_Block $block      Block instance.
 */

defined( 'ABSPATH' ) || exit;

$vertifeed_layout           = isset( $attributes['layout'] ) && 'carousel' === $attributes['layout'] ? 'carousel' : 'grid';
$vertifeed_columns          = isset( $attributes['columns'] ) ? max( 1, min( 6, (int) $attributes['columns'] ) ) : 3;
$vertifeed_columns_tablet   = ! empty( $attributes['columnsTablet'] ) ? max( 1, min( 6, (int) $attributes['columnsTablet'] ) ) : min( $vertifeed_columns, 3 );
$vertifeed_columns_mobile   = ! empty( $attributes['columnsMobile'] ) ? max( 1, min( 6, (int) $attributes['columnsMobile'] ) ) : min( $vertifeed_columns, 2 );
$vertifeed_gap              = isset( $attributes['gap'] ) ? max( 0, min( 48, (int) $attributes['gap'] ) ) : 8;
$vertifeed_tile_aspect      = isset( $attributes['tileAspectRatio'] ) ? $attributes['tileAspectRatio'] : '9/16';
$vertifeed_tile_alignment   = isset( $attributes['tileAlignment'] ) ? $attributes['tileAlignment'] : 'left';
$vertifeed_tile_radius      = isset( $attributes['tileRadius'] ) ? max( 0, min( 32, (int) $attributes['tileRadius'] ) ) : 8;
$vertifeed_show_tile_title  = ! empty( $attributes['showTileTitle'] );
$vertifeed_hover_preview    = ! empty( $attributes['hoverPreview'] );
$vertifeed_autoplay         = isset( $attributes['autoplay'] ) ? (bool) $attributes['autoplay'] : true;
$vertifeed_loop_feed        = isset( $attributes['loopFeed'] ) ? (bool) $attributes['loopFeed'] : true;
$vertifeed_show_progress    = isset( $attributes['showProgress'] ) ? (bool) $attributes['showProgress'] : true;
$vertifeed_show_mute_toggle = isset( $attributes['showMuteToggle'] ) ? (bool) $attributes['showMuteToggle'] : true;
$vertifeed_show_share       = isset( $attributes['showShare'] ) ? (bool) $attributes['showShare'] : true;
$vertifeed_show_branding    = isset( $attributes['showBranding'] ) ? (bool) $attributes['showBranding'] : false;

$vertifeed_feed_id = '';
if ( ! empty( $attributes['feedId'] ) ) {
	$vertifeed_feed_id = preg_replace( '/[^a-zA-Z0-9]/', '', (string) $attributes['feedId'] );
	if ( ! is_string( $vertifeed_feed_id ) ) {
		$vertifeed_feed_id = '';
	}
}

// Only allow numeric aspect ratios for the CSS custom property.
$vertifeed_aspect_css = '9 / 16';
if ( is_string( $vertifeed_tile_aspect )
	&& preg_match( '/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/', $vertifeed_tile_aspect, $vertifeed_aspect_match )
) {
	$vertifeed_aspect_css = $vertifeed_aspect_match[1] . ' / ' . $vertifeed_aspect_match[2];
}

$vertifeed_style_parts = array(
	'--vf-columns: ' . $vertifeed_columns,
	'--vf-columns-tablet: ' . $vertifeed_columns_tablet,
	'--vf-columns-mobile: ' . $vertifeed_columns_mobile,
	'--vf-gap: ' . $vertifeed_gap . 'px',
	'--vf-tile-aspect: ' . $vertifeed_aspect_css,
	'--vf-radius: ' . $vertifeed_tile_radius . 'px',
);

$vertifeed_inner_blocks = isset( $block->parsed_block['innerBlocks'] ) ? $block->parsed_block['innerBlocks'] : array();

if ( '' === $vertifeed_feed_id ) {
	$vertifeed_fallback_ids = array();
	foreach ( $vertifeed_inner_blocks as $vertifeed_inner_for_id ) {
		$vertifeed_fallback_video = isset( $vertifeed_inner_for_id['attrs']['videoId'] ) ? (int) $vertifeed_inner_for_id['attrs']['videoId'] : 0;
		if ( $vertifeed_fallback_video ) {
			$vertifeed_fallback_ids[] = $vertifeed_fallback_video;
		}
	}
	$vertifeed_feed_id = substr( md5( implode( ',', $vertifeed_fallback_ids ) ), 0, 8 );
}

$vertifeed_align_class = 'vertifeed__gallery--align-left';
if ( in_array( $vertifeed_tile_alignment, array( 'left', 'center', 'right' ), true ) ) {
	$vertifeed_align_class = 'vertifeed__gallery--align-' . $vertifeed_tile_alignment;
}
$vertifeed_layout_class = 'vertifeed__gallery--' . $vertifeed_layout;

$vertifeed_context = array(
	'feedId'          => $vertifeed_feed_id,
	'isOpen'          => false,
	'autoplay'        => $vertifeed_autoplay,
	'loopFeed'        => $vertifeed_loop_feed,
	'showProgress'    => $vertifeed_show_progress,
	'showMuteToggle'  => $vertifeed_show_mute_toggle,
	'showShare'       => $vertifeed_show_share,
	'activeIndex'     => 0,
	'isMuted'         => true,
	'totalItems'      => 0,
	'progressValue'   => 0,
	'isSeeking'       => false,
	'isPaused'        => true,
	'hasCaptions'       => false,
	'captionsEnabled'   => false,
	'activeCaptionText' => '',
	'toastMessage'      => '',
	'touchStartY'     => 0,
	'isDragging'      => false,
	'muteLabel'       => __( 'Mute', 'vertifeed' ),
	'unmuteLabel'     => __( 'Unmute', 'vertifeed' ),
	'copiedLabel'     => __( 'Link copied', 'vertifeed' ),
	'captionsOnLabel' => __( 'Turn off captions', 'vertifeed' ),
	'captionsOffLabel' => __( 'Turn on captions', 'vertifeed' ),
);

/**
 * Filter the Interactivity API context for a VertiFeed gallery.
 *
 * @since 1.2.0
 *
 * @param array    $vertifeed_context Interactivity context array.
 * @param array    $attributes        Gallery block attributes.
 * @param WP_Block $block             Gallery block instance.
 */
$vertifeed_context = apply_filters( 'vertifeed_gallery_context', $vertifeed_context, $attributes, $block );

$vertifeed_wrapper_attributes = get_block_wrapper_attributes(
	array(
		'class'               => 'vertifeed__feed',
		'style'               => implode( '; ', $vertifeed_style_parts ),
		'data-vf-id'          => $vertifeed_feed_id,
		'data-wp-interactive' => 'vertifeed',
		'data-wp-context'     => wp_json_encode( $vertifeed_context ),
		'data-wp-init'        => 'callbacks.onInit',
	)
);
?>
<div <?php echo $vertifeed_wrapper_attributes; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<?php if ( 'carousel' === $vertifeed_layout ) : ?>
		<div class="vertifeed__carousel-wrap">
	<?php endif; ?>

	<div class="vertifeed__gallery <?php echo esc_attr( $vertifeed_layout_class . ' ' . $vertifeed_align_class ); ?>" role="list">
		<?php
		$vertifeed_tile_index = 0;
		foreach ( $vertifeed_inner_blocks as $vertifeed_inner_block ) :
			$vertifeed_inner_attrs = isset( $vertifeed_inner_block['attrs'] ) ? $vertifeed_inner_block['attrs'] : array();
			$vertifeed_video_id    = isset( $vertifeed_inner_attrs['videoId'] ) ? (int) $vertifeed_inner_attrs['videoId'] : 0;

			if ( ! $vertifeed_video_id || ! wp_attachment_is( 'video', $vertifeed_video_id ) ) {
				continue;
			}

			// Resolve a poster image only when it points to an actual image attachment.
			$vertifeed_poster_id  = isset( $vertifeed_inner_attrs['posterId'] ) ? (int) $vertifeed_inner_attrs['posterId'] : 0;
			$vertifeed_poster_url = '';

			if ( $vertifeed_poster_id && wp_attachment_is_image( $vertifeed_poster_id ) ) {
				$vertifeed_poster_url = wp_get_attachment_image_url( $vertifeed_poster_id, 'medium_large' );
			}

			// Fallback: the video's first frame as the tile thumbnail.
			$vertifeed_video_url = wp_get_attachment_url( $vertifeed_video_id );

			if ( ! $vertifeed_poster_url && ! $vertifeed_video_url ) {
				continue;
			}

			$vertifeed_title      = isset( $vertifeed_inner_attrs['title'] ) ? $vertifeed_inner_attrs['title'] : '';
			$vertifeed_caption    = isset( $vertifeed_inner_attrs['caption'] ) ? $vertifeed_inner_attrs['caption'] : '';
			$vertifeed_video_post = get_post( $vertifeed_video_id );
			$vertifeed_post_title = $vertifeed_video_post ? $vertifeed_video_post->post_title : '';
			$vertifeed_label      = $vertifeed_title ? $vertifeed_title : ( $vertifeed_caption ? $vertifeed_caption : ( $vertifeed_post_title ? $vertifeed_post_title : __( 'video', 'vertifeed' ) ) );
			$vertifeed_tile_title = $vertifeed_title ? $vertifeed_title : $vertifeed_post_title;
			?>
			<button
				type="button"
				class="vertifeed__tile"
				role="listitem"
				data-index="<?php echo esc_attr( (string) $vertifeed_tile_index ); ?>"
				data-vf-video-id="<?php echo esc_attr( (string) $vertifeed_video_id ); ?>"
				data-wp-on--click="actions.openAt"
				<?php if ( $vertifeed_hover_preview && $vertifeed_video_url ) : ?>
					data-wp-on--mouseenter="actions.onTileMouseEnter"
					data-wp-on--mouseleave="actions.onTileMouseLeave"
				<?php endif; ?>
				aria-label="<?php echo esc_attr( sprintf( /* translators: %s: video title or caption */ __( 'Play video: %s', 'vertifeed' ), $vertifeed_label ) ); ?>"
			>
				<?php if ( $vertifeed_poster_url ) : ?>
					<img
						class="vertifeed__tile-image"
						src="<?php echo esc_url( $vertifeed_poster_url ); ?>"
						alt=""
						loading="lazy"
						decoding="async"
					/>
					<?php if ( $vertifeed_hover_preview && $vertifeed_video_url ) : ?>
						<video
							class="vertifeed__tile-hover-video"
							data-hover-src="<?php echo esc_url( $vertifeed_video_url ); ?>"
							muted
							loop
							playsinline
							preload="none"
							tabindex="-1"
							aria-hidden="true"
						></video>
					<?php endif; ?>
				<?php else : ?>
					<video
						class="vertifeed__tile-image vertifeed__tile-video"
						src="<?php echo esc_url( $vertifeed_video_url ); ?>#t=0.1"
						preload="metadata"
						muted
						loop
						playsinline
						tabindex="-1"
						aria-hidden="true"
					></video>
				<?php endif; ?>
				<span class="vertifeed__play-icon" aria-hidden="true"></span>
				<?php if ( $vertifeed_show_tile_title && $vertifeed_tile_title ) : ?>
					<span class="vertifeed__tile-title"><?php echo esc_html( $vertifeed_tile_title ); ?></span>
				<?php endif; ?>
				<?php
				/**
				 * Fires inside each gallery tile button after default tile elements.
				 *
				 * @since 1.2.0
				 *
				 * @param array $vertifeed_inner_attrs Video item block attributes.
				 * @param int   $vertifeed_tile_index  Zero-based tile index.
				 * @param array $attributes            Gallery block attributes.
				 */
				do_action( 'vertifeed_tile_content', $vertifeed_inner_attrs, $vertifeed_tile_index, $attributes );
				?>
			</button>
			<?php
			++$vertifeed_tile_index;
		endforeach;
		?>
	</div>

	<?php if ( 'carousel' === $vertifeed_layout ) : ?>
		<button
			type="button"
			class="vertifeed__carousel-btn vertifeed__carousel-btn--prev"
			data-wp-on--click="actions.carouselPrev"
			aria-label="<?php esc_attr_e( 'Previous videos', 'vertifeed' ); ?>"
		>
			<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
		</button>
		<button
			type="button"
			class="vertifeed__carousel-btn vertifeed__carousel-btn--next"
			data-wp-on--click="actions.carouselNext"
			aria-label="<?php esc_attr_e( 'Next videos', 'vertifeed' ); ?>"
		>
			<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
		</button>
		</div>
	<?php endif; ?>

	<div
		class="vertifeed__overlay"
		data-wp-bind--hidden="!context.isOpen"
		role="dialog"
		aria-modal="true"
		aria-label="<?php esc_attr_e( 'Video player', 'vertifeed' ); ?>"
		data-wp-on--keydown="actions.onKeydown"
		data-wp-on--wheel="actions.onWheel"
		data-wp-on--touchstart="actions.onTouchStart"
		data-wp-on--touchmove="actions.onTouchMove"
		data-wp-on--touchend="actions.onTouchEnd"
		tabindex="-1"
		hidden
	>
		<div class="vertifeed__viewport">
			<div
				class="vertifeed__track"
				data-wp-style--transform="state.trackTransform"
			>
				<?php echo $content; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>

			<?php if ( $vertifeed_show_branding ) : ?>
				<div class="vertifeed__branding" aria-hidden="true">
					<svg class="vertifeed__branding-mark" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
						<rect x="3.5" y="4" width="2.5" height="16" rx="1.25" fill="currentColor" opacity="0.55"/>
						<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M8 4h7.5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2.4 5.2 4.2 2.4a.9.9 0 0 1 0 1.55l-4.2 2.4A.9.9 0 0 1 9.1 14.7V9.9A.9.9 0 0 1 10.4 9.2Z"/>
						<rect x="18" y="4" width="3" height="16" rx="1.5" fill="currentColor"/>
					</svg>
					<span class="vertifeed__branding-text">
						<span class="vertifeed__branding-made"><?php esc_html_e( 'Made with', 'vertifeed' ); ?></span>
						<span class="vertifeed__branding-name">VertiFeed</span>
					</span>
				</div>
			<?php endif; ?>

			<button
				type="button"
				class="vertifeed__close"
				data-wp-on--click="actions.close"
				aria-label="<?php esc_attr_e( 'Close video player', 'vertifeed' ); ?>"
			>
				<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
			</button>

			<div
				class="vertifeed__pause-icon"
				data-wp-bind--hidden="!context.isPaused"
				aria-hidden="true"
			>
				<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
					<rect x="6" y="5" width="4" height="14" rx="1.2"/>
					<rect x="14" y="5" width="4" height="14" rx="1.2"/>
				</svg>
			</div>

			<div class="vertifeed__actions">
				<?php if ( $vertifeed_show_mute_toggle ) : ?>
					<button
						type="button"
						class="vertifeed__action-btn vertifeed__mute-btn"
						data-wp-on--click="actions.toggleMute"
						data-wp-bind--aria-label="state.muteLabel"
					>
						<span class="vertifeed__mute-icon" data-wp-bind--hidden="!context.isMuted" aria-hidden="true">
							<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
						</span>
						<span class="vertifeed__mute-icon" data-wp-bind--hidden="context.isMuted" aria-hidden="true">
							<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
						</span>
					</button>
				<?php endif; ?>

				<button
					type="button"
					class="vertifeed__action-btn vertifeed__cc-btn"
					data-wp-bind--hidden="!context.hasCaptions"
					data-wp-class--is-active="context.captionsEnabled"
					data-wp-on--click="actions.toggleCaptions"
					data-wp-bind--aria-pressed="context.captionsEnabled"
					data-wp-bind--aria-label="state.captionsLabel"
					hidden
				>
					<span aria-hidden="true">CC</span>
				</button>

				<?php if ( $vertifeed_show_share ) : ?>
					<button
						type="button"
						class="vertifeed__action-btn vertifeed__share-btn"
						data-wp-on--click="actions.share"
						aria-label="<?php esc_attr_e( 'Share video', 'vertifeed' ); ?>"
					>
						<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
					</button>
				<?php endif; ?>

				<?php
				/**
				 * Fires inside the player overlay action rail after default controls.
				 *
				 * @since 1.2.0
				 *
				 * @param array    $attributes Gallery block attributes.
				 * @param WP_Block $block      Gallery block instance.
				 */
				do_action( 'vertifeed_overlay_controls', $attributes, $block );
				?>
			</div>

			<div
				class="vertifeed__captions"
				aria-live="polite"
				data-wp-text="context.activeCaptionText"
				data-wp-bind--hidden="!state.showCaptionText"
				hidden
			></div>

			<div
				class="vertifeed__toast"
				role="status"
				aria-live="polite"
				data-wp-text="context.toastMessage"
				data-wp-bind--hidden="!context.toastMessage"
				hidden
			></div>

			<?php if ( $vertifeed_show_progress ) : ?>
				<div
					class="vertifeed__feed-progress"
					role="slider"
					tabindex="0"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-label="<?php esc_attr_e( 'Seek video', 'vertifeed' ); ?>"
					data-wp-bind--aria-valuenow="state.progressValue"
					data-wp-class--is-seeking="context.isSeeking"
					data-wp-on--pointerdown="actions.onSeekPointerDown"
					data-wp-on--pointermove="actions.onSeekPointerMove"
					data-wp-on--pointerup="actions.onSeekPointerUp"
					data-wp-on--pointercancel="actions.onSeekPointerUp"
					data-wp-on--keydown="actions.onSeekKeydown"
					data-wp-on--click="actions.stopEvent"
					data-wp-on--touchstart="actions.stopPropagation"
				>
					<div class="vertifeed__feed-progress-bar" data-wp-style--width="state.progress"></div>
				</div>
			<?php endif; ?>
		</div>

		<div class="vertifeed__desktop-nav" aria-label="<?php esc_attr_e( 'Video navigation', 'vertifeed' ); ?>">
			<button
				type="button"
				class="vertifeed__nav-btn vertifeed__nav-btn--prev"
				data-wp-on--click="actions.prev"
				aria-label="<?php esc_attr_e( 'Previous video', 'vertifeed' ); ?>"
			>
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>
			</button>
			<button
				type="button"
				class="vertifeed__nav-btn vertifeed__nav-btn--next"
				data-wp-on--click="actions.next"
				aria-label="<?php esc_attr_e( 'Next video', 'vertifeed' ); ?>"
			>
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
			</button>
			<div class="vertifeed__nav-hint" aria-hidden="true">
				<?php esc_html_e( 'Swipe or scroll', 'vertifeed' ); ?>
			</div>
		</div>
	</div>
</div>
