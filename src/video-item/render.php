<?php
/**
 * VertiFeed Video block render callback.
 *
 * @package VertiFeed
 *
 * @var array    $attributes Block attributes.
 * @var string   $content    Block inner content.
 * @var WP_Block $block      Block instance.
 */

defined( 'ABSPATH' ) || exit;

$vertifeed_video_id       = isset( $attributes['videoId'] ) ? (int) $attributes['videoId'] : 0;
$vertifeed_title          = isset( $attributes['title'] ) ? $attributes['title'] : '';
$vertifeed_caption        = isset( $attributes['caption'] ) ? $attributes['caption'] : '';
$vertifeed_poster_id      = isset( $attributes['posterId'] ) ? (int) $attributes['posterId'] : 0;
$vertifeed_captions_id    = isset( $attributes['captionsId'] ) ? (int) $attributes['captionsId'] : 0;
$vertifeed_captions_lang  = ! empty( $attributes['captionsLang'] ) ? sanitize_text_field( (string) $attributes['captionsLang'] ) : 'en';
$vertifeed_captions_label = ! empty( $attributes['captionsLabel'] ) ? sanitize_text_field( (string) $attributes['captionsLabel'] ) : __( 'Captions', 'vertifeed' );

if ( ! $vertifeed_video_id || ! wp_attachment_is( 'video', $vertifeed_video_id ) ) {
	return;
}

$vertifeed_video_url = wp_get_attachment_url( $vertifeed_video_id );

if ( ! $vertifeed_video_url ) {
	return;
}

$vertifeed_poster_url = '';

if ( $vertifeed_poster_id ) {
	$vertifeed_poster_url = wp_get_attachment_image_url( $vertifeed_poster_id, 'large' );
}

if ( ! $vertifeed_poster_url ) {
	$vertifeed_poster_url = wp_get_attachment_image_url( $vertifeed_video_id, 'large' );
}

$vertifeed_captions_url = '';
if ( $vertifeed_captions_id ) {
	$vertifeed_captions_url = wp_get_attachment_url( $vertifeed_captions_id );
}

$vertifeed_wrapper_attributes = get_block_wrapper_attributes(
	array(
		'class'            => 'vertifeed__item',
		'data-vf-video-id' => (string) $vertifeed_video_id,
	)
);
?>
<div <?php echo $vertifeed_wrapper_attributes; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<?php if ( $vertifeed_poster_url ) : ?>
		<div
			class="vertifeed__backdrop"
			style="background-image: url( <?php echo esc_url( $vertifeed_poster_url ); ?> );"
			aria-hidden="true"
		></div>
	<?php else : ?>
		<video
			class="vertifeed__backdrop vertifeed__backdrop--video"
			data-src="<?php echo esc_url( $vertifeed_video_url ); ?>#t=0.1"
			muted
			playsinline
			preload="none"
			tabindex="-1"
			aria-hidden="true"
		></video>
	<?php endif; ?>
	<video
		class="vertifeed__video"
		data-src="<?php echo esc_url( $vertifeed_video_url ); ?>"
		<?php if ( $vertifeed_poster_url ) : ?>
			poster="<?php echo esc_url( $vertifeed_poster_url ); ?>"
		<?php endif; ?>
		playsinline
		muted
		preload="none"
		data-wp-on--click="actions.togglePlay"
	>
		<?php if ( $vertifeed_captions_url ) : ?>
			<track
				kind="captions"
				src="<?php echo esc_url( $vertifeed_captions_url ); ?>"
				srclang="<?php echo esc_attr( $vertifeed_captions_lang ); ?>"
				label="<?php echo esc_attr( $vertifeed_captions_label ); ?>"
			/>
		<?php endif; ?>
	</video>

	<div class="vertifeed__scrim" aria-hidden="true"></div>

	<div class="vertifeed__bottom">
		<?php if ( $vertifeed_title || $vertifeed_caption ) : ?>
		<div class="vertifeed__meta">
			<?php if ( $vertifeed_title ) : ?>
				<h3 class="vertifeed__title"><?php echo esc_html( $vertifeed_title ); ?></h3>
			<?php endif; ?>
			<?php if ( $vertifeed_caption ) : ?>
				<p class="vertifeed__desc"><?php echo esc_html( $vertifeed_caption ); ?></p>
			<?php endif; ?>
		</div>
		<?php endif; ?>

		<?php
		/**
		 * Fires inside each video slide's bottom overlay stack after the title/caption meta block.
		 *
		 * @since 1.2.0
		 *
		 * @param array    $attributes Video item block attributes.
		 * @param WP_Block $block      Video item block instance.
		 */
		do_action( 'vertifeed_item_overlay_content', $attributes, $block );
		?>
	</div>
</div>
