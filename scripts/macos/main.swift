import AppKit

let browser = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/Chromium.app")
let workspace = NSWorkspace.shared
let configuration = NSWorkspace.OpenConfiguration()
configuration.createsNewApplicationInstance = true

func fail(_ error: Error) -> Never {
    NSAlert(error: error).runModal()
    exit(1)
}

do {
    let support = try FileManager.default.url(for: .applicationSupportDirectory,
        in: .userDomainMask, appropriateFor: nil, create: true)
    let profile = support.appendingPathComponent("Nault Chromium/Profile")
    try FileManager.default.createDirectory(at: profile, withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
    configuration.arguments = [
        "--user-data-dir=\(profile.path)",
        "--no-first-run", "--no-default-browser-check",
        "--app=https://twister32.changeip.org/"
    ]
    workspace.openApplication(at: browser, configuration: configuration) { _, error in
        if let error = error { fail(error) }
        exit(0)
    }
    NSApplication.shared.run()
} catch {
    fail(error)
}
