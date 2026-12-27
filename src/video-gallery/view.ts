/**
 * VertiFeed Gallery frontend interactivity.
 */
import {
	store,
	getContext,
	getElement,
	withScope,
	withSyncEvent,
} from '@wordpress/interactivity';

const SWIPE_THRESHOLD = 50;
const SCROLL_LOCK_CLASS = 'vertifeed--scroll-locked';
const NAV_LOCK_MS = 140;
const WHEEL_IDLE_MS = 120;
const REPUSH_RATIO = 1.8;
const MIN_WHEEL_DELTA = 6;
const SEEK_STEP_S = 5;
const TOAST_DURATION_MS = 2200;
const PROGRESS_MILESTONES = [ 25, 50, 75 ];
const FOCUSABLE_SELECTOR =
	'button:not([disabled]):not([hidden]), a[href]:not([hidden]), input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])';

type TimerHandle = ReturnType< typeof setTimeout > | null;

interface VertiFeedContext {
	feedId: string;
	activeIndex: number;
	totalItems: number;
	isOpen: boolean;
	isMuted: boolean;
	autoplay: boolean;
	loopFeed: boolean;
	showShare: boolean;
	progressValue: number;
	isSeeking: boolean;
	isPaused: boolean;
	hasCaptions: boolean;
	captionsEnabled: boolean;
	activeCaptionText: string;
	toastMessage: string;
	touchStartY: number;
	isDragging: boolean;
	muteLabel: string;
	unmuteLabel: string;
	copiedLabel: string;
	captionsOnLabel: string;
	captionsOffLabel: string;
}

interface OverlayElements {
	overlay: HTMLElement | null;
	items: HTMLElement[];
	videos: HTMLVideoElement[];
}

interface ParsedFeedHash {
	feedId: string;
	index: number;
}

let lastFocusedTile: HTMLElement | null = null;

interface FeedNavState {
	isNavigating: boolean;
	navLockTimer: TimerHandle;
	wheelGestureActive: boolean;
	wheelIdleTimer: TimerHandle;
	lastWheelDelta: number;
	toastTimer: TimerHandle;
}

const feedNavState = new WeakMap< HTMLElement, FeedNavState >();

function getNavState( feedRoot: HTMLElement | null ): FeedNavState | null {
	if ( ! feedRoot ) {
		return null;
	}

	let state = feedNavState.get( feedRoot );
	if ( ! state ) {
		state = {
			isNavigating: false,
			navLockTimer: null,
			wheelGestureActive: false,
			wheelIdleTimer: null,
			lastWheelDelta: 0,
			toastTimer: null,
		};
		feedNavState.set( feedRoot, state );
	}
	return state;
}

function lockNavigation( feedRoot: HTMLElement | null ): void {
	const state = getNavState( feedRoot );
	if ( ! state ) {
		return;
	}

	state.isNavigating = true;
	if ( state.navLockTimer ) {
		clearTimeout( state.navLockTimer );
	}
	state.navLockTimer = setTimeout( () => {
		state.isNavigating = false;
	}, NAV_LOCK_MS );
}

function endWheelGestureSoon( feedRoot: HTMLElement | null ): void {
	const state = getNavState( feedRoot );
	if ( ! state ) {
		return;
	}

	if ( state.wheelIdleTimer ) {
		clearTimeout( state.wheelIdleTimer );
	}
	state.wheelIdleTimer = setTimeout( () => {
		state.wheelGestureActive = false;
	}, WHEEL_IDLE_MS );
}

function resetNavigationState( feedRoot: HTMLElement | null ): void {
	const state = getNavState( feedRoot );
	if ( ! state ) {
		return;
	}

	state.isNavigating = false;
	state.wheelGestureActive = false;
	state.lastWheelDelta = 0;
	if ( state.navLockTimer ) {
		clearTimeout( state.navLockTimer );
		state.navLockTimer = null;
	}
	if ( state.wheelIdleTimer ) {
		clearTimeout( state.wheelIdleTimer );
		state.wheelIdleTimer = null;
	}
	if ( state.toastTimer ) {
		clearTimeout( state.toastTimer );
		state.toastTimer = null;
	}
}

function getVideoIdAt( feedRoot: HTMLElement | null, index: number ): number {
	const { items } = getOverlayElements( feedRoot );
	const item = items[ index ];
	const raw = item?.getAttribute( 'data-vf-video-id' );
	return raw ? parseInt( raw, 10 ) || 0 : 0;
}

function emitVertiFeedEvent(
	feedRoot: HTMLElement | null,
	name: string,
	detail: Record< string, unknown >
): void {
	if ( ! feedRoot ) {
		return;
	}
	feedRoot.dispatchEvent(
		new CustomEvent( name, {
			bubbles: true,
			detail,
		} )
	);
}

function getFocusableElements( container: HTMLElement | null ): HTMLElement[] {
	if ( ! container ) {
		return [];
	}
	return Array.from(
		container.querySelectorAll< HTMLElement >( FOCUSABLE_SELECTOR )
	).filter( ( el ) => {
		if ( el.closest( '[hidden]' ) ) {
			return false;
		}
		const style = window.getComputedStyle( el );
		return style.display !== 'none' && style.visibility !== 'hidden';
	} );
}

function readActiveCueText( track: TextTrack ): string {
	if ( ! track.activeCues || track.activeCues.length === 0 ) {
		return '';
	}
	const parts: string[] = [];
	for ( let i = 0; i < track.activeCues.length; i++ ) {
		const cue = track.activeCues[ i ] as VTTCue;
		if ( cue?.text ) {
			parts.push( cue.text );
		}
	}
	return parts.join( '\n' );
}

function syncVideoCaptions(
	ctx: VertiFeedContext,
	video: HTMLVideoElement | null
): void {
	ctx.activeCaptionText = '';
	if ( ! video ) {
		ctx.hasCaptions = false;
		return;
	}
	const tracks = video.querySelectorAll( 'track' );
	ctx.hasCaptions = tracks.length > 0;

	for ( let i = 0; i < video.textTracks.length; i++ ) {
		const track = video.textTracks[ i ];
		track.oncuechange = null;

		if ( i === 0 && ctx.captionsEnabled ) {
			// 'hidden' loads & fires cuechange without drawing native bottom-clipped cues.
			track.mode = 'hidden';
			ctx.activeCaptionText = readActiveCueText( track );
			track.oncuechange = () => {
				if ( ctx.captionsEnabled ) {
					ctx.activeCaptionText = readActiveCueText( track );
				} else {
					ctx.activeCaptionText = '';
				}
			};
		} else {
			track.mode = 'disabled';
		}
	}
}

function showToast(
	feedRoot: HTMLElement | null,
	ctx: VertiFeedContext,
	message: string
): void {
	const state = getNavState( feedRoot );
	ctx.toastMessage = message;
	if ( ! state ) {
		return;
	}
	if ( state.toastTimer ) {
		clearTimeout( state.toastTimer );
	}
	state.toastTimer = setTimeout(
		withScope( () => {
			ctx.toastMessage = '';
			state.toastTimer = null;
		} ),
		TOAST_DURATION_MS
	);
}

function buildShareUrl( feedRoot: HTMLElement | null, index: number ): string {
	const feedId = getFeedId( feedRoot );
	const base = `${ window.location.origin }${ window.location.pathname }${ window.location.search }`;
	return feedId ? `${ base }#vf-${ feedId }-${ index + 1 }` : window.location.href;
}

async function copyText( text: string ): Promise< boolean > {
	if ( navigator.clipboard?.writeText ) {
		try {
			await navigator.clipboard.writeText( text );
			return true;
		} catch {
			// Fall through to execCommand fallback.
		}
	}
	const textarea = document.createElement( 'textarea' );
	textarea.value = text;
	textarea.setAttribute( 'readonly', '' );
	textarea.style.position = 'fixed';
	textarea.style.opacity = '0';
	document.body.appendChild( textarea );
	textarea.select();
	let ok = false;
	try {
		ok = document.execCommand( 'copy' );
	} catch {
		ok = false;
	}
	document.body.removeChild( textarea );
	return ok;
}

function getFeedRoot( element: Element | null ): HTMLElement | null {
	return ( element?.closest?.( '.vertifeed__feed' ) as HTMLElement ) ?? null;
}

function getFeedId( feedRoot: HTMLElement | null ): string {
	return feedRoot?.getAttribute( 'data-vf-id' ) || '';
}

/**
 * Temporarily disable the track transition so a jump (open or wrap-around)
 * snaps into place instead of sweeping through every reel.
 */
function snapTrack( feedRoot: HTMLElement | null ): void {
	const track = feedRoot?.querySelector< HTMLElement >(
		'.vertifeed__track'
	);
	if ( ! track ) {
		return;
	}

	track.style.transition = 'none';
	requestAnimationFrame( () => {
		requestAnimationFrame( () => {
			track.style.transition = '';
		} );
	} );
}

function clearWrapGhost( feedRoot: HTMLElement | null ): void {
	feedRoot
		?.querySelectorAll( '.vertifeed__wrap-ghost' )
		.forEach( ( el ) => el.remove() );
}

/**
 * Smoothly animate a loop wrap (last → first or first → last) in the natural
 * swipe direction by sliding out a snapshot of the outgoing slide while the
 * target slide enters from the opposite edge.
 */
function animateWrapTransition(
	feedRoot: HTMLElement | null,
	outgoingItem: HTMLElement | undefined,
	targetIndex: number,
	direction: 1 | -1
): void {
	if (
		! feedRoot ||
		! outgoingItem ||
		window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ||
		typeof Element.prototype.animate !== 'function'
	) {
		snapTrack( feedRoot );
		return;
	}

	const viewport = feedRoot.querySelector< HTMLElement >(
		'.vertifeed__viewport'
	);
	const track = feedRoot.querySelector< HTMLElement >( '.vertifeed__track' );
	if ( ! viewport || ! track ) {
		snapTrack( feedRoot );
		return;
	}

	clearWrapGhost( feedRoot );

	const ghost = document.createElement( 'div' );
	ghost.className = 'vertifeed__item vertifeed__wrap-ghost';
	ghost.style.position = 'absolute';
	ghost.style.inset = '0';
	ghost.style.zIndex = '4';
	ghost.style.pointerEvents = 'none';
	ghost.style.height = '100dvh';

	// Capture the live video frame onto a canvas if available, else fall back to poster.
	const srcVideo = outgoingItem.querySelector< HTMLVideoElement >(
		'.vertifeed__video'
	);
	let drewFrame = false;
	if (
		srcVideo &&
		srcVideo.readyState >= 2 &&
		srcVideo.videoWidth > 0 &&
		srcVideo.videoHeight > 0
	) {
		try {
			const canvas = document.createElement( 'canvas' );
			canvas.width = srcVideo.videoWidth;
			canvas.height = srcVideo.videoHeight;
			canvas.className = 'vertifeed__video';
			const ctx2d = canvas.getContext( '2d' );
			if ( ctx2d ) {
				ctx2d.drawImage( srcVideo, 0, 0, canvas.width, canvas.height );
				ghost.appendChild( canvas );
				drewFrame = true;
			}
		} catch {
			drewFrame = false;
		}
	}

	if ( ! drewFrame ) {
		const poster = srcVideo?.getAttribute( 'poster' );
		if ( poster ) {
			const img = document.createElement( 'img' );
			img.src = poster;
			img.alt = '';
			img.className = 'vertifeed__video';
			ghost.appendChild( img );
		}
	}

	const scrim = outgoingItem.querySelector( '.vertifeed__scrim' );
	if ( scrim ) {
		ghost.appendChild( scrim.cloneNode( true ) );
	}
	const bottom = outgoingItem.querySelector( '.vertifeed__bottom' );
	if ( bottom ) {
		const bottomClone = bottom.cloneNode( true ) as HTMLElement;
		bottomClone.querySelectorAll( '*' ).forEach( ( node ) => {
			Array.from( node.attributes ).forEach( ( attr ) => {
				if ( attr.name.startsWith( 'data-wp-' ) ) {
					node.removeAttribute( attr.name );
				}
			} );
		} );
		ghost.appendChild( bottomClone );
	}

	viewport.appendChild( ghost );

	const duration = 350;
	const easing = 'cubic-bezier(0.4, 0, 0.2, 1)';
	const outY = direction > 0 ? '-100dvh' : '100dvh';
	const inOffset = direction > 0 ? '100dvh' : '-100dvh';
	const targetTransform = `translateY(calc(${ targetIndex } * -100dvh))`;
	const startTransform = `translateY(calc(${ targetIndex } * -100dvh + ${ inOffset }))`;

	track.style.transition = 'none';

	const ghostAnim = ghost.animate(
		[
			{ transform: 'translateY(0)' },
			{ transform: `translateY(${ outY })` },
		],
		{ duration, easing, fill: 'forwards' }
	);

	const trackAnim = track.animate(
		[
			{ transform: startTransform },
			{ transform: targetTransform },
		],
		{ duration, easing }
	);

	const cleanup = () => {
		ghost.remove();
		track.style.transition = '';
	};

	ghostAnim.onfinish = cleanup;
	trackAnim.oncancel = cleanup;
}

function getOverlayElements( feedRoot: HTMLElement | null ): OverlayElements {
	if ( ! feedRoot ) {
		return { overlay: null, items: [], videos: [] };
	}

	const overlay = feedRoot.querySelector< HTMLElement >(
		'.vertifeed__overlay'
	);

	return {
		overlay,
		items: overlay
			? Array.from(
					overlay.querySelectorAll< HTMLElement >(
						'.vertifeed__item'
					)
			  )
			: [],
		videos: overlay
			? Array.from(
					overlay.querySelectorAll< HTMLVideoElement >(
						'.vertifeed__video'
					)
			  )
			: [],
	};
}

function lockBodyScroll(): void {
	document.documentElement.classList.add( SCROLL_LOCK_CLASS );
}

function unlockBodyScroll(): void {
	document.documentElement.classList.remove( SCROLL_LOCK_CLASS );
}

function neighborIndexes(
	index: number,
	total: number,
	loopFeed: boolean
): Set< number > {
	const keep = new Set< number >( [ index ] );

	if ( total <= 1 ) {
		return keep;
	}

	if ( index - 1 >= 0 ) {
		keep.add( index - 1 );
	} else if ( loopFeed ) {
		keep.add( total - 1 );
	}

	if ( index + 1 < total ) {
		keep.add( index + 1 );
	} else if ( loopFeed ) {
		keep.add( 0 );
	}

	return keep;
}

function setVideoSource(
	video: HTMLVideoElement,
	shouldHaveSrc: boolean
): void {
	const dataSrc = video.getAttribute( 'data-src' );
	if ( ! dataSrc ) {
		return;
	}

	if ( shouldHaveSrc ) {
		if ( video.getAttribute( 'src' ) !== dataSrc ) {
			video.setAttribute( 'src', dataSrc );
		}
		return;
	}

	if ( ! video.hasAttribute( 'src' ) ) {
		return;
	}

	video.pause();
	video.removeAttribute( 'src' );
	video.load();
}

function hydrateAround(
	feedRoot: HTMLElement | null,
	activeIndex: number,
	loopFeed: boolean
): void {
	const { items } = getOverlayElements( feedRoot );
	const keep = neighborIndexes( activeIndex, items.length, loopFeed );

	items.forEach( ( item, i ) => {
		item.querySelectorAll< HTMLVideoElement >( 'video' ).forEach(
			( video ) => {
				setVideoSource( video, keep.has( i ) );
			}
		);
	} );
}

function unloadOverlayVideos( feedRoot: HTMLElement | null ): void {
	const { items } = getOverlayElements( feedRoot );

	items.forEach( ( item ) => {
		item.querySelectorAll< HTMLVideoElement >( 'video' ).forEach(
			( video ) => {
				setVideoSource( video, false );
			}
		);
	} );
}

function parseVertiFeedHash(): ParsedFeedHash | null {
	const raw = window.location.hash.replace( /^#/, '' );
	const match = raw.match( /^vf-(.+)-(\d+)$/ );

	if ( ! match ) {
		return null;
	}

	const n = parseInt( match[ 2 ], 10 );
	if ( ! Number.isFinite( n ) || n < 1 ) {
		return null;
	}

	return { feedId: match[ 1 ], index: n - 1 };
}

function writeFeedHash(
	feedRoot: HTMLElement | null,
	index: number
): void {
	const feedId = getFeedId( feedRoot );
	if ( ! feedId ) {
		return;
	}

	const nextHash = `#vf-${ feedId }-${ index + 1 }`;
	if ( window.location.hash !== nextHash ) {
		history.replaceState(
			null,
			'',
			`${ window.location.pathname }${ window.location.search }${ nextHash }`
		);
	}
}

function clearFeedHash( feedRoot: HTMLElement | null ): void {
	const feedId = getFeedId( feedRoot );
	const parsed = parseVertiFeedHash();

	if ( ! feedId || ! parsed || parsed.feedId !== feedId ) {
		return;
	}

	history.replaceState(
		null,
		'',
		`${ window.location.pathname }${ window.location.search }`
	);
}

function getActiveVideo(
	feedRoot: HTMLElement | null,
	index: number
): HTMLVideoElement | null {
	const { videos } = getOverlayElements( feedRoot );
	return videos[ index ] ?? null;
}

function applySeekRatio(
	ctx: VertiFeedContext,
	video: HTMLVideoElement | null,
	ratio: number
): void {
	if ( ! video || ! video.duration || Number.isNaN( video.duration ) ) {
		return;
	}

	const clamped = Math.min( 1, Math.max( 0, ratio ) );
	video.currentTime = clamped * video.duration;
	ctx.progressValue = clamped * 100;
}

const { actions } = store( 'vertifeed', {
	state: {
		get trackTransform(): string {
			const ctx = getContext< VertiFeedContext >();
			return `translateY(calc(${ ctx.activeIndex } * -100dvh))`;
		},
		get muteLabel(): string {
			const ctx = getContext< VertiFeedContext >();
			return ctx.isMuted
				? ctx.unmuteLabel || 'Unmute'
				: ctx.muteLabel || 'Mute';
		},
		get captionsLabel(): string {
			const ctx = getContext< VertiFeedContext >();
			return ctx.captionsEnabled
				? ctx.captionsOnLabel || 'Turn off captions'
				: ctx.captionsOffLabel || 'Turn on captions';
		},
		get showCaptionText(): boolean {
			const ctx = getContext< VertiFeedContext >();
			return Boolean( ctx.captionsEnabled && ctx.activeCaptionText );
		},
		get progress(): string {
			const ctx = getContext< VertiFeedContext >();
			return `${ ctx.progressValue || 0 }%`;
		},
		get progressValue(): number {
			const ctx = getContext< VertiFeedContext >();
			return Math.round( ctx.progressValue || 0 );
		},
	},

	actions: {
		openAt( event: MouseEvent ): void {
			const ctx = getContext< VertiFeedContext >();
			const currentTarget = event.currentTarget as HTMLElement;
			const index = parseInt(
				currentTarget.getAttribute( 'data-index' ) ?? '',
				10
			);

			if ( Number.isNaN( index ) ) {
				return;
			}

			lastFocusedTile = currentTarget;
			ctx.isOpen = true;
			lockBodyScroll();

			const feedRoot = getFeedRoot( currentTarget );
			const { overlay } = getOverlayElements( feedRoot );

			if ( overlay ) {
				overlay.removeAttribute( 'hidden' );
				overlay.focus( { preventScroll: true } );
			}

			snapTrack( feedRoot );
			actions.setActive( index );
			emitVertiFeedEvent( feedRoot, 'vertifeed:open', {
				feedId: getFeedId( feedRoot ),
				index,
				videoId: getVideoIdAt( feedRoot, index ),
			} );
		},

		close: withSyncEvent( ( event?: Event ): void => {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const { videos } = getOverlayElements( feedRoot );
			const closedIndex = ctx.activeIndex;

			ctx.isOpen = false;
			ctx.progressValue = 0;
			ctx.isSeeking = false;
			ctx.isPaused = true;
			ctx.activeCaptionText = '';
			ctx.toastMessage = '';
			unlockBodyScroll();
			clearWrapGhost( feedRoot );
			resetNavigationState( feedRoot );
			clearFeedHash( feedRoot );

			videos.forEach( ( video ) => {
				video.pause();
				video.ontimeupdate = null;
				video.onended = null;
				video.onplay = null;
				video.onpause = null;
			} );
			unloadOverlayVideos( feedRoot );

			emitVertiFeedEvent( feedRoot, 'vertifeed:close', {
				feedId: getFeedId( feedRoot ),
				index: closedIndex,
				videoId: getVideoIdAt( feedRoot, closedIndex ),
			} );

			if ( lastFocusedTile?.focus ) {
				lastFocusedTile.focus();
			}

			if ( event?.preventDefault ) {
				event.preventDefault();
			}
		} ),

		toggleMute: withSyncEvent( ( event: Event ): void => {
			event.stopPropagation();
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const { videos } = getOverlayElements( feedRoot );

			ctx.isMuted = ! ctx.isMuted;

			videos.forEach( ( video ) => {
				video.muted = ctx.isMuted;
			} );
		} ),

		toggleCaptions: withSyncEvent( ( event: Event ): void => {
			event.stopPropagation();
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const video = getActiveVideo( feedRoot, ctx.activeIndex );

			ctx.captionsEnabled = ! ctx.captionsEnabled;
			syncVideoCaptions( ctx, video );
		} ),

		share: withSyncEvent( ( event: Event ): void => {
			event.stopPropagation();
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const shareBtn = event.currentTarget as HTMLElement | null;
			const url = buildShareUrl( feedRoot, ctx.activeIndex );
			const { items } = getOverlayElements( feedRoot );
			const activeItem = items[ ctx.activeIndex ];
			const title =
				activeItem?.querySelector( '.vertifeed__title' )?.textContent ||
				document.title;

			const copyAndNotify = withScope( () => {
				copyText( url ).then(
					withScope( ( ok ) => {
						if ( ok ) {
							showToast(
								feedRoot,
								ctx,
								ctx.copiedLabel || 'Link copied'
							);
							if ( shareBtn ) {
								shareBtn.classList.add( 'is-active' );
								setTimeout( () => {
									shareBtn.classList.remove( 'is-active' );
								}, TOAST_DURATION_MS );
							}
						} else {
							showToast( feedRoot, ctx, url );
						}
					} )
				);
			} );

			if (
				typeof navigator.share === 'function' &&
				window.matchMedia( '(pointer: coarse)' ).matches
			) {
				navigator
					.share( { title, url } )
					.catch( ( err: unknown ) => {
						if (
							err instanceof DOMException &&
							err.name === 'AbortError'
						) {
							return;
						}
						copyAndNotify();
					} );
				return;
			}

			copyAndNotify();
		} ),

		carouselPrev( event: Event ): void {
			event.stopPropagation();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const gallery =
				feedRoot?.querySelector< HTMLElement >( '.vertifeed__gallery' );
			if ( ! gallery ) {
				return;
			}
			const step = Math.max( 200, Math.round( gallery.clientWidth * 0.8 ) );
			gallery.scrollBy( { left: -step, behavior: 'smooth' } );
		},

		carouselNext( event: Event ): void {
			event.stopPropagation();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const gallery =
				feedRoot?.querySelector< HTMLElement >( '.vertifeed__gallery' );
			if ( ! gallery ) {
				return;
			}
			const step = Math.max( 200, Math.round( gallery.clientWidth * 0.8 ) );
			gallery.scrollBy( { left: step, behavior: 'smooth' } );
		},

		onTileMouseEnter( event: MouseEvent ): void {
			if (
				window.matchMedia( '(prefers-reduced-motion: reduce)' )
					.matches ||
				! window.matchMedia( '(hover: hover)' ).matches
			) {
				return;
			}
			const tile = event.currentTarget as HTMLElement | null;
			if ( ! tile ) {
				return;
			}
			const hoverVideo = tile.querySelector< HTMLVideoElement >(
				'.vertifeed__tile-hover-video'
			);
			const fallbackVideo = tile.querySelector< HTMLVideoElement >(
				'.vertifeed__tile-video'
			);
			const video = hoverVideo || fallbackVideo;
			if ( ! video ) {
				return;
			}
			if ( hoverVideo ) {
				const src = hoverVideo.getAttribute( 'data-hover-src' );
				if ( src && hoverVideo.getAttribute( 'src' ) !== src ) {
					hoverVideo.setAttribute( 'src', src );
				}
			}
			video.muted = true;
			tile.classList.add( 'is-hover-playing' );
			video.play().catch( () => {} );
		},

		onTileMouseLeave( event: MouseEvent ): void {
			const tile = event.currentTarget as HTMLElement | null;
			if ( ! tile ) {
				return;
			}
			tile.classList.remove( 'is-hover-playing' );
			const video = tile.querySelector< HTMLVideoElement >(
				'.vertifeed__tile-hover-video, .vertifeed__tile-video'
			);
			if ( ! video ) {
				return;
			}
			video.pause();
			if ( video.readyState > 0 ) {
				video.currentTime = 0;
			}
		},

		togglePlay( event: Event ): void {
			const target = event.target as HTMLElement | null;
			if (
				! target ||
				target.tagName !== 'VIDEO' ||
				! target.classList.contains( 'vertifeed__video' )
			) {
				return;
			}

			actions.toggleActivePlay();
		},

		toggleActivePlay(): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const video = getActiveVideo( feedRoot, ctx.activeIndex );

			if ( ! video ) {
				return;
			}

			if ( video.paused ) {
				video.play().catch( () => {} );
			} else {
				video.pause();
			}
		},

		stopEvent: withSyncEvent( ( event: Event ): void => {
			event.preventDefault();
			event.stopPropagation();
		} ),

		stopPropagation: withSyncEvent( ( event: Event ): void => {
			event.stopPropagation();
		} ),

		onSeekPointerDown: withSyncEvent( ( event: PointerEvent ): void => {
			event.preventDefault();
			event.stopPropagation();

			const ctx = getContext< VertiFeedContext >();
			const slider = event.currentTarget as HTMLElement;

			ctx.isSeeking = true;
			slider.setPointerCapture( event.pointerId );
			slider.focus( { preventScroll: true } );
			actions.seekToPointer( event );
		} ),

		onSeekPointerMove: withSyncEvent( ( event: PointerEvent ): void => {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isSeeking ) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			actions.seekToPointer( event );
		} ),

		onSeekPointerUp: withSyncEvent( ( event: PointerEvent ): void => {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isSeeking ) {
				return;
			}

			event.stopPropagation();
			ctx.isSeeking = false;
		} ),

		seekToPointer( event: PointerEvent ): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const slider = event.currentTarget as HTMLElement;
			const rect = slider.getBoundingClientRect();
			const ratio =
				rect.width > 0
					? ( event.clientX - rect.left ) / rect.width
					: 0;

			applySeekRatio(
				ctx,
				getActiveVideo( feedRoot, ctx.activeIndex ),
				ratio
			);
		},

		onSeekKeydown: withSyncEvent( ( event: KeyboardEvent ): void => {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isOpen ) {
				return;
			}

			if ( event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' ) {
				return;
			}

			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const video = getActiveVideo( feedRoot, ctx.activeIndex );
			if ( ! video || ! video.duration ) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			const delta =
				event.key === 'ArrowLeft' ? -SEEK_STEP_S : SEEK_STEP_S;
			applySeekRatio(
				ctx,
				video,
				( video.currentTime + delta ) / video.duration
			);
		} ),

		onWheel: withSyncEvent( ( event: WheelEvent ): void => {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isOpen || ctx.isSeeking ) {
				return;
			}

			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const state = getNavState( feedRoot );
			if ( ! state ) {
				return;
			}

			event.preventDefault();

			const absDelta = Math.abs( event.deltaY );

			if ( state.wheelGestureActive ) {
				const isFreshPush =
					absDelta > MIN_WHEEL_DELTA &&
					absDelta > state.lastWheelDelta * REPUSH_RATIO;

				state.lastWheelDelta = Math.max( absDelta, MIN_WHEEL_DELTA );
				endWheelGestureSoon( feedRoot );

				if ( ! isFreshPush ) {
					return;
				}
			} else {
				state.wheelGestureActive = true;
				state.lastWheelDelta = Math.max( absDelta, MIN_WHEEL_DELTA );
				endWheelGestureSoon( feedRoot );
			}

			if ( event.deltaY > 0 ) {
				actions.next();
			} else if ( event.deltaY < 0 ) {
				actions.prev();
			}
		} ),

		onKeydown: withSyncEvent( ( event: KeyboardEvent ): void => {
			const ctx = getContext< VertiFeedContext >();

			if ( event.key === 'Escape' && ctx.isOpen ) {
				event.preventDefault();
				actions.close( event );
				return;
			}

			if ( ! ctx.isOpen ) {
				return;
			}

			if ( event.key === 'Tab' ) {
				const { ref } = getElement();
				const feedRoot = getFeedRoot( ref );
				const { overlay } = getOverlayElements( feedRoot );
				const focusables = getFocusableElements( overlay );
				if ( focusables.length > 0 ) {
					const first = focusables[ 0 ];
					const last = focusables[ focusables.length - 1 ];
					const active = document.activeElement as HTMLElement | null;

					if ( event.shiftKey ) {
						if (
							active === first ||
							active === overlay ||
							! overlay?.contains( active )
						) {
							event.preventDefault();
							last.focus();
						}
					} else if (
						active === last ||
						! overlay?.contains( active )
					) {
						event.preventDefault();
						first.focus();
					}
				}
				return;
			}

			const target = event.target as HTMLElement | null;
			const tag = target?.tagName || '';

			if ( event.key === 'ArrowDown' ) {
				event.preventDefault();
				actions.next();
			} else if ( event.key === 'ArrowUp' ) {
				event.preventDefault();
				actions.prev();
			} else if ( event.key === 'm' || event.key === 'M' ) {
				actions.toggleMute( event );
			} else if ( event.key === ' ' || event.key === 'k' || event.key === 'K' ) {
				if ( event.key === ' ' && ( tag === 'BUTTON' || event.repeat ) ) {
					return;
				}
				event.preventDefault();
				actions.toggleActivePlay();
			}
		} ),

		onTouchStart( event: TouchEvent ): void {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isOpen || ctx.isSeeking ) {
				return;
			}

			ctx.touchStartY = event.touches[ 0 ].clientY;
			ctx.isDragging = true;
		},

		onTouchMove: withSyncEvent( ( event: TouchEvent ): void => {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isOpen || ! ctx.isDragging || ctx.isSeeking ) {
				return;
			}
			event.preventDefault();
		} ),

		onTouchEnd( event: TouchEvent ): void {
			const ctx = getContext< VertiFeedContext >();
			if ( ! ctx.isOpen || ! ctx.isDragging ) {
				return;
			}

			const touchEndY = event.changedTouches[ 0 ].clientY;
			const deltaY = ctx.touchStartY - touchEndY;

			if ( Math.abs( deltaY ) > SWIPE_THRESHOLD ) {
				if ( deltaY > 0 ) {
					actions.next();
				} else {
					actions.prev();
				}
			}

			ctx.isDragging = false;
		},

		syncFromHash(): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const feedId = getFeedId( feedRoot );
			const parsed = parseVertiFeedHash();

			if ( ! feedId || ! parsed || parsed.feedId !== feedId ) {
				if ( ctx.isOpen ) {
					actions.close();
				}
				return;
			}

			const { items, overlay } = getOverlayElements( feedRoot );
			if ( ! items.length ) {
				return;
			}

			const index = Math.min( parsed.index, items.length - 1 );

			if ( ! ctx.isOpen ) {
				ctx.isOpen = true;
				lockBodyScroll();
				if ( overlay ) {
					overlay.removeAttribute( 'hidden' );
					overlay.focus( { preventScroll: true } );
				}
				snapTrack( feedRoot );
			}

			actions.setActive( index, true );
		},

		next(): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const state = getNavState( feedRoot );

			if ( ! ctx.isOpen || ! state || state.isNavigating ) {
				return;
			}

			const { items } = getOverlayElements( feedRoot );
			const total = items.length;

			if ( total <= 1 ) {
				return;
			}

			let nextIndex = ctx.activeIndex + 1;
			let wrapDir: 0 | 1 | -1 = 0;

			if ( nextIndex >= total ) {
				if ( ctx.loopFeed ) {
					nextIndex = 0;
					wrapDir = 1;
				} else {
					return;
				}
			}

			lockNavigation( feedRoot );
			actions.setActive( nextIndex, false, wrapDir );
		},

		prev(): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const state = getNavState( feedRoot );

			if ( ! ctx.isOpen || ! state || state.isNavigating ) {
				return;
			}

			const { items } = getOverlayElements( feedRoot );
			const total = items.length;

			if ( total <= 1 ) {
				return;
			}

			let prevIndex = ctx.activeIndex - 1;
			let wrapDir: 0 | 1 | -1 = 0;

			if ( prevIndex < 0 ) {
				if ( ctx.loopFeed ) {
					prevIndex = total - 1;
					wrapDir = -1;
				} else {
					return;
				}
			}

			lockNavigation( feedRoot );
			actions.setActive( prevIndex, false, wrapDir );
		},

		setActive(
			index: number,
			snap = false,
			wrapDir: 0 | 1 | -1 = 0
		): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const { items, videos } = getOverlayElements( feedRoot );

			if ( index < 0 || index >= items.length ) {
				return;
			}

			const prevIndex = ctx.activeIndex;

			if ( wrapDir !== 0 ) {
				animateWrapTransition(
					feedRoot,
					items[ prevIndex ],
					index,
					wrapDir
				);
			} else if ( snap ) {
				snapTrack( feedRoot );
			}

			ctx.activeIndex = index;
			ctx.totalItems = items.length;
			ctx.progressValue = 0;
			ctx.isSeeking = false;

			const willAutoplay =
				ctx.isOpen &&
				ctx.autoplay &&
				! window.matchMedia( '(prefers-reduced-motion: reduce)' )
					.matches;

			ctx.isPaused = ! willAutoplay;

			if ( ctx.isOpen ) {
				hydrateAround( feedRoot, index, ctx.loopFeed );
				writeFeedHash( feedRoot, index );
				emitVertiFeedEvent( feedRoot, 'vertifeed:slideChange', {
					feedId: getFeedId( feedRoot ),
					index,
					videoId: getVideoIdAt( feedRoot, index ),
					totalItems: items.length,
				} );
			}

			syncVideoCaptions( ctx, videos[ index ] ?? null );

			const firedMilestones = new Set< number >();

			videos.forEach( ( video, i ) => {
				video.onplay = null;
				video.onpause = null;
				video.ontimeupdate = null;
				video.onended = null;
				video.pause();

				if ( video.hasAttribute( 'src' ) ) {
					video.currentTime = 0;
				}

				if ( i !== index ) {
					return;
				}

				video.muted = ctx.isMuted;

				const videoId = getVideoIdAt( feedRoot, i );
				const feedId = getFeedId( feedRoot );

				video.onplay = () => {
					if ( ctx.activeIndex === i ) {
						ctx.isPaused = false;
						emitVertiFeedEvent( feedRoot, 'vertifeed:play', {
							feedId,
							index: i,
							videoId,
						} );
					}
				};
				video.onpause = () => {
					if ( ctx.activeIndex === i ) {
						ctx.isPaused = true;
						emitVertiFeedEvent( feedRoot, 'vertifeed:pause', {
							feedId,
							index: i,
							videoId,
							currentTime: video.currentTime,
							duration: video.duration || 0,
						} );
					}
				};

				if ( willAutoplay ) {
					video.play().catch( () => {
						ctx.isPaused = true;
					} );
				}

				video.ontimeupdate = () => {
					if (
						ctx.activeIndex === i &&
						! ctx.isSeeking &&
						video.duration
					) {
						const pct = ( video.currentTime / video.duration ) * 100;
						ctx.progressValue = pct;
						for ( const milestone of PROGRESS_MILESTONES ) {
							if (
								pct >= milestone &&
								! firedMilestones.has( milestone )
							) {
								firedMilestones.add( milestone );
								emitVertiFeedEvent(
									feedRoot,
									'vertifeed:progress',
									{
										feedId,
										index: i,
										videoId,
										milestone,
									}
								);
							}
						}
					}
				};

				video.onended = () => {
					if ( ctx.activeIndex === i ) {
						emitVertiFeedEvent( feedRoot, 'vertifeed:complete', {
							feedId,
							index: i,
							videoId,
						} );
						if ( ctx.loopFeed || i < items.length - 1 ) {
							actions.next();
						}
					}
				};
			} );
		},
	},

	callbacks: {
		onInit(): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = ref as HTMLElement | null;
			const { items, videos } = getOverlayElements( feedRoot );

			ctx.totalItems = items.length;
			ctx.activeIndex = 0;
			ctx.isMuted = true;
			ctx.isOpen = false;
			ctx.progressValue = 0;
			ctx.isSeeking = false;
			ctx.isPaused = true;

			videos.forEach( ( video ) => {
				video.muted = true;
				video.playsInline = true;
			} );

			const onHashChange = withScope( () => {
				actions.syncFromHash();
			} );
			window.addEventListener( 'hashchange', onHashChange );

			if ( parseVertiFeedHash() ) {
				actions.syncFromHash();
			}
		},
	},
} );
