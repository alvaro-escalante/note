import AppKit

let arguments = CommandLine.arguments
guard arguments.count == 3,
      let icon = NSImage(contentsOfFile: arguments[1]),
      FileManager.default.fileExists(atPath: arguments[2]),
      NSWorkspace.shared.setIcon(icon, forFile: arguments[2], options: []) else {
    FileHandle.standardError.write(Data("Could not embed the Finder icon in the unsigned Notex app.\n".utf8))
    exit(EXIT_FAILURE)
}
