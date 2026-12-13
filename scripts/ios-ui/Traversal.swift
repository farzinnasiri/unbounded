import XCTest

// Run against the installed Release .app without linking a test harness to
// the game. This also catches native touch routing and safe-area regressions.
final class Traversal: XCTestCase {
    @MainActor
    func testSaltPrint() { ride(family: "salt") }

    @MainActor
    func testWindLoom() { ride(family: "wind") }

    @MainActor
    func testRecording() { ride(family: "video") }

    @MainActor
    private func ride(family: String) {
        let wind = family == "wind"
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.oooflabs.unbounded.internal")
        app.launch()

        func element(_ label: String) -> XCUIElement {
            app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        }
        func tap(_ label: String) {
            let item = element(label)
            XCTAssertTrue(item.waitForExistence(timeout: 45), "Missing \(label)")
            item.tap()
        }
        func observe(_ name: String) {
            let frame = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            frame.lifetime = .keepAlways
            frame.name = name
            add(frame)
        }
        func push(_ x: CGFloat, _ y: CGFloat, _ duration: TimeInterval) {
            XCTAssertTrue(element("Worlds").waitForExistence(timeout: 45))
            let pad = app.coordinate(withNormalizedOffset: CGVector(dx: 0.219, dy: 0.855))
            let destination = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
            pad.press(forDuration: 0.15, thenDragTo: destination, withVelocity: .fast, thenHoldForDuration: duration)
        }

        XCTAssertGreaterThan(app.frame.height, app.frame.width)
        if family == "video" {
            // Use the ordinary interface after both measured rides have
            // finished. Only this separate run has a video encoder active.
            let brake = app.coordinate(withNormalizedOffset: CGVector(dx: 0.716, dy: 0.897))
            let jump = app.coordinate(withNormalizedOffset: CGVector(dx: 0.716, dy: 0.806))
            let slider = app.coordinate(withNormalizedOffset: CGVector(dx: 0.891, dy: 0.874))
            let full = app.coordinate(withNormalizedOffset: CGVector(dx: 0.891, dy: 0.769))
            let low = app.coordinate(withNormalizedOffset: CGVector(dx: 0.891, dy: 0.928))
            let panorama = app.coordinate(withNormalizedOffset: CGVector(dx: 0.18, dy: 0.49))
            let right = app.coordinate(withNormalizedOffset: CGVector(dx: 0.83, dy: 0.47))
            for (world, traveler) in [("Salt Print", "Sirocco"), ("Wind Loom", "Ibis"), ("Amlis Sea", "Kite")] {
                tap("Worlds")
                tap(world)
                tap("Worlds")
                tap(traveler)
                tap("Worlds")
                tap("Return to start")
                if world == "Salt Print" {
                    low.tap()
                    observe("salt-drift")
                    full.tap()
                    observe("salt-grip")
                    panorama.press(forDuration: 0.15, thenDragTo: right, withVelocity: .slow, thenHoldForDuration: 0.5)
                    slider.press(forDuration: 0.15, thenDragTo: full)
                    push(0.219, 0.755, 2.45)
                    jump.tap()
                    push(0.398, 0.844, 1)
                    push(0.056, 0.79, 1.15)
                } else if world == "Wind Loom" {
                    jump.press(forDuration: 1.4)
                    push(0.219, 0.755, 4.7)
                    push(0.219, 0.943, 1.24)
                    push(0.34, 0.855, 1.5)
                } else {
                    push(0.219, 0.755, 2.4)
                    full.press(forDuration: 0.15, thenDragTo: slider)
                    push(0.35, 0.795, 1.7)
                    observe("kite-dive")
                    jump.press(forDuration: 3.8)
                    observe("kite-rise")
                }
                brake.press(forDuration: 1.35)
                XCTAssertTrue(element("Worlds").exists)
            }
            return
        }
        if wind {
            tap("Worlds")
            tap("Wind Loom")
        }
        push(0.219, 0.755, 4.2)
        observe(wind ? "wind-glide" : "salt-carve")
        tap("Developer mode")
        tap("Stats")
        XCTAssertTrue(element("Copy run report").waitForExistence(timeout: 20))
        observe(family + "-stats")
        tap("Run 30 s test")
        XCTAssertTrue(element("Cancel test").waitForExistence(timeout: 20))
        XCTAssertTrue(element("Ride report").waitForExistence(timeout: 120))
        observe(family + "-report")
        tap("Copy run report")
        XCTAssertTrue(element("Run report copied.").waitForExistence(timeout: 12))
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.51, dy: 0.82))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.51, dy: 0.34))
        start.press(forDuration: 0.16, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.35)
        XCTAssertTrue(element("Sampled peak").waitForExistence(timeout: 12))
        observe(family + "-sound")
        let db = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH 'dBFS'")).firstMatch
        XCTAssertTrue(db.waitForExistence(timeout: 12), "Audio output stayed silent")
        start.press(forDuration: 0.16, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.35)
        observe(family + "-draw")
        tap("Resume")
        XCTAssertTrue(element("Worlds").waitForExistence(timeout: 20))
    }
}
