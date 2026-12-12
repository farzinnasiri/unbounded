import XCTest

// Run against the installed Release .app without linking a test harness to
// the game. This also catches native touch routing and safe-area regressions.
final class Traversal: XCTestCase {
    @MainActor
    func testSaltPrint() { testRide(wind: false) }

    @MainActor
    func testWindLoom() { testRide(wind: true) }

    @MainActor
    private func testRide(wind: Bool) {
        let family = wind ? "wind" : "salt"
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
        func runForward() {
            XCTAssertTrue(element("Worlds").waitForExistence(timeout: 45))
            let pad = app.coordinate(withNormalizedOffset: CGVector(dx: 0.219, dy: 0.855))
            let push = app.coordinate(withNormalizedOffset: CGVector(dx: 0.219, dy: 0.755))
            pad.press(forDuration: 0.18, thenDragTo: push, withVelocity: .fast, thenHoldForDuration: 4.2)
        }

        XCTAssertGreaterThan(app.frame.height, app.frame.width)
        if wind {
            tap("Worlds")
            tap("Wind Loom")
        }
        runForward()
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
