SHELL := /bin/bash
.DEFAULT_GOAL := help
PORT ?= 8081
RECORD ?= false

.PHONY: help install dev dev-portless expo-dev dev-client start expo web ios android \
	check test typecheck doctor bench bench-hermes qa qa-ui qa-links qa-discover qa-space qa-threshold qa-cross qa-traverse qa-soar qa-floes qa-gully qa-faults qa-tide qa-surfaces qa-wardrobe qa-figures motion-audit silhouettes qa-arches qa-motion qa-journey route-book qa-trial qa-endurance qa-residency qa-stress profile film record replay atlas build-web deploy \
	build-ios-dev build-ios-internal build-ios-sim test-ios-sim build-android-dev build-android-internal \
	builds credentials

help: ## List commands
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "make %-24s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install the pinned dependencies
	pnpm install --frozen-lockfile

dev: ## Start the dev client and web through Portless, with LAN Metro
	pnpm run dev

dev-portless expo-dev dev-client: dev

start: ## Start Metro for the installed dev client without Portless
	pnpm run start --port $(PORT)

expo: start

web: ## Open the browser build on PORT (default 8081)
	pnpm run web --port $(PORT)

ios: ## Open the installed dev client in iOS Simulator
	pnpm run start --ios --port $(PORT)

android: ## Open the installed dev client on Android
	pnpm run start --android --port $(PORT)

check: ## Run type checks and unit tests
	pnpm run check

typecheck: ## Check TypeScript
	pnpm run typecheck

test: ## Run unit tests
	pnpm run test

doctor: ## Check Expo SDK and dependencies
	pnpm run doctor

qa: ## Run browser replays against a running Metro server
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa

qa-ui: ## Exercise multitouch, settings, overlays and saves with Chrome
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa ui

qa-links: ## Check three web arrival links and preserve locally edited worlds
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa links

qa-discover: ## Visit generated worlds, switch, restore a mark and re-enter a world code
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa discover

qa-space: ## Ride through recursive volumes and compare gravity, terrain and contact with the browser
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa space

qa-threshold: ## Thread a natural arch with and without Surge
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa threshold

qa-cross: ## Check moving crossings, reduced motion and held steering
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa cross

qa-traverse: ## Check charge, pressure, skimming, swimming and breaches
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa traverse

qa-soar: ## Inspect the ascent and high-altitude views
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa soar

qa-floes: ## Inspect frozen shelves, channels and near-water collision
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa floes

qa-faults: ## Survey uplifted cliffs and compare against GPU terrain
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa faults

qa-gully: ## Inspect tight banks from several angles
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa gully

qa-arches: ## Check approaches, clearances and views across rock arches
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa arches

qa-motion: ## Compare tick-by-tick motion in Node and a browser, without Metro
	pnpm exec tsx scripts/qa-motion.mjs

qa-journey: ## Compare the first two minutes of both presets and four generated worlds
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa journey

route-book: ## Assemble an offline map and timeline of completed qa-journey rides
	pnpm exec tsx scripts/route-book.mjs

qa-tide: ## Follow an underwater dive, kick, breach and splashdown
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa tide

qa-surfaces: ## Check boot imprints and responses on powder, brine, ice, rock and lava
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa surfaces

motion-audit: ## Check all four limb joints and save the largest movement per world
	pnpm exec tsx scripts/check-motion.ts

silhouettes: ## Inspect the projected travelers as black silhouettes at phone scale
	pnpm exec tsx scripts/silhouettes.ts

qa-figures: ## Inspect eight azimuths of six poses from the running game
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa figures

qa-wardrobe: ## Inspect each traveler from the front, back, side, in motion and aloft
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa wardrobe

qa-trial: ## Exercise the 30 second phone benchmark and restore in Chrome
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa trial

qa-endurance: ## Ride through twenty worlds offline in one release Chrome session
	QA_URL="$${QA_URL:-https://unbounded.farzin-nasiri.workers.dev}" pnpm run qa endurance-site

qa-residency: ## Check retained memory in the same scene after repeated world crossings
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa residency

record: ## Record real-time multitouch gameplay from Chrome
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa record

film: ## Export 30 fps fixed-tick clips, stills and input logs with ffmpeg
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa film

replay: ## Render a copied manual run with REPORT=path/to/report.json
	@test -n "$$REPORT" || (echo 'Use make replay REPORT=/path/to/report.json' && exit 2)
	QA_URL="http://localhost:$(PORT)" pnpm run qa replay

atlas: ## Capture a reproducible survey of seeds for art and movement review
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa atlas

qa-stress: ## Compare GPU and collision heights across origins, seeds and LOD changes
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa stress

profile: ## Sample interactive GPU / CPU timings against Metro
	QA_URL="$${QA_URL:-http://localhost:$(PORT)}" pnpm run qa timing

bench-hermes: ## Profile scene preparation in release Hermes on macOS
	bash scripts/bench-hermes.sh

bench: ## Run performance measurements
	pnpm run bench

build-web: ## Export the browser build into dist/
	pnpm run build

deploy: ## Deploy the browser build to Cloudflare
	pnpm run deploy

# The public runner never receives a signing key, profile or install URL.
# BUILD=<GitHub run ID> resumes the local steps of a completed build.
build-ios-dev: ## Build Unbounded Dev and show its private install QR
	python3 scripts/ios-build.py development-device

build-ios-internal: ## Build the offline iPhone app and show its private install QR
	python3 scripts/ios-build.py internal

build-ios-sim: ## Build an unsigned arm64 Simulator app on GitHub
	rnd build --platform ios --profile development

test-ios-sim: ## Test both rides on iOS Simulator. RECORD=true adds a separate video
	gh workflow run eas-build.yml --ref main -f platform=ios -f profile=simulator-internal -f record="$(RECORD)"

build-android-dev: ## Build the Android dev client APK on GitHub
	rnd build --platform android --profile development-device

build-android-internal: ## Build the Android offline test APK on GitHub
	rnd build --platform android --profile internal

builds: ## List recent cloud builds and their GitHub run IDs
	gh run list --workflow eas-build.yml

credentials: ## Check local iPhone signing and install access without publishing
	python3 scripts/ios-build.py --check
