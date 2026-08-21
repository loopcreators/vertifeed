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

type TimerHandle = ReturnType< typeof setTimeout > | null;

interface VertiFeedContext {
	activeIndex: number;
	totalItems: number;
	isOpen: boolean;
	isMuted: boolean;
	autoplay: boolean;
	loopFeed: boolean;
	progressValue: number;
	isSeeking: boolean;
	isPaused: boolean;
	touchStartY: number;
	isDragging: boolean;
	muteLabel: string;
	unmuteLabel: string;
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
				overlay.focus();
			}

			snapTrack( feedRoot );
			actions.setActive( index );
		},

		close: withSyncEvent( ( event?: Event ): void => {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const { videos } = getOverlayElements( feedRoot );

			ctx.isOpen = false;
			ctx.progressValue = 0;
			ctx.isSeeking = false;
			ctx.isPaused = true;
			unlockBodyScroll();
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
			slider.focus();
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
					overlay.focus();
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
			let wrap = false;

			if ( nextIndex >= total ) {
				if ( ctx.loopFeed ) {
					nextIndex = 0;
					wrap = true;
				} else {
					return;
				}
			}

			lockNavigation( feedRoot );
			actions.setActive( nextIndex, wrap );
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
			let wrap = false;

			if ( prevIndex < 0 ) {
				if ( ctx.loopFeed ) {
					prevIndex = total - 1;
					wrap = true;
				} else {
					return;
				}
			}

			lockNavigation( feedRoot );
			actions.setActive( prevIndex, wrap );
		},

		setActive( index: number, snap = false ): void {
			const ctx = getContext< VertiFeedContext >();
			const { ref } = getElement();
			const feedRoot = getFeedRoot( ref );
			const { items, videos } = getOverlayElements( feedRoot );

			if ( index < 0 || index >= items.length ) {
				return;
			}

			if ( snap ) {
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
			}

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

				video.onplay = () => {
					if ( ctx.activeIndex === i ) {
						ctx.isPaused = false;
					}
				};
				video.onpause = () => {
					if ( ctx.activeIndex === i ) {
						ctx.isPaused = true;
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
						ctx.progressValue =
							( video.currentTime / video.duration ) * 100;
					}
				};

				video.onended = () => {
					if ( ctx.activeIndex === i ) {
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
