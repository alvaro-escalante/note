// Renders the Notex app icon at 1024x1024 from the notebook artwork.
//
//   swift render.swift <notebook.png> <out.png> mac|bleed
//
// mac:   Apple's macOS icon grid: an 824x824 continuous-corner rounded square
//        centred on the canvas, with its drop shadow in the 100px margin.
// bleed: the same background filling the whole canvas (PWA maskable and
//        apple-touch-icon, which the platform masks itself), with the notebook
//        inside the maskable safe zone.
import AppKit

let args = CommandLine.arguments
guard args.count == 4, let art = NSImage(contentsOfFile: args[1]),
      let artImage = art.cgImage(forProposedRect: nil, context: nil, hints: nil),
      ["mac", "bleed"].contains(args[3]) else {
    FileHandle.standardError.write(Data("usage: render.swift <notebook.png> <out.png> mac|bleed\n".utf8))
    exit(EXIT_FAILURE)
}
let mac = args[3] == "mac"
let size = 1024.0

// Apple's continuous ("squircle") corner, as UIKit draws it for a radius r.
func continuousRect(_ rect: CGRect, radius r: CGFloat) -> CGPath {
    let p = CGMutablePath()
    let (x0, y0, x1, y1) = (rect.minX, rect.minY, rect.maxX, rect.maxY)
    // Each corner as offsets from its vertex along the two edges it joins.
    let k: [(CGFloat, CGFloat)] = [
        (1.52866483, 0), (1.08849323, 0), (0.86840689, 0), (0.63149399, 0.07491100),
        (0.37282401, 0.16906001), (0.16906001, 0.37282401), (0.07491100, 0.63149399),
        (0, 0.86840689), (0, 1.08849323), (0, 1.52866483),
    ]
    // Corner vertex, direction into the edge we arrive on, direction into the next edge.
    let corners: [(CGPoint, CGVector, CGVector)] = [
        (CGPoint(x: x1, y: y0), CGVector(dx: -1, dy: 0), CGVector(dx: 0, dy: 1)),
        (CGPoint(x: x1, y: y1), CGVector(dx: 0, dy: -1), CGVector(dx: -1, dy: 0)),
        (CGPoint(x: x0, y: y1), CGVector(dx: 1, dy: 0), CGVector(dx: 0, dy: -1)),
        (CGPoint(x: x0, y: y0), CGVector(dx: 0, dy: 1), CGVector(dx: 1, dy: 0)),
    ]
    for (i, (v, a, b)) in corners.enumerated() {
        let pt = { (o: (CGFloat, CGFloat)) in
            CGPoint(x: v.x + (a.dx * o.0 + b.dx * o.1) * r, y: v.y + (a.dy * o.0 + b.dy * o.1) * r)
        }
        if i == 0 { p.move(to: pt(k[0])) } else { p.addLine(to: pt(k[0])) }
        for j in stride(from: 1, to: 10, by: 3) {
            p.addCurve(to: pt(k[j + 2]), control1: pt(k[j]), control2: pt(k[j + 1]))
        }
    }
    p.closeSubpath()
    return p
}

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8,
                    bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.interpolationQuality = .high

let tile = mac ? CGRect(x: 100, y: 100, width: 824, height: 824)
               : CGRect(x: 0, y: 0, width: size, height: size)
let shape = mac ? continuousRect(tile, radius: 185.4) : CGPath(rect: tile, transform: nil)

if mac {
    // Apple's template shadow, kept inside the canvas margin.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 28,
                  color: CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.5))
    ctx.addPath(shape)
    ctx.setFillColor(CGColor(srgbRed: 0.1, green: 0.1, blue: 0.11, alpha: 1))
    ctx.fillPath()
    ctx.restoreGState()
}

// Dark background, close to the Dock the notebook was designed against.
ctx.saveGState()
ctx.addPath(shape)
ctx.clip()
let gradient = CGGradient(colorsSpace: space, colors: [
    CGColor(srgbRed: 0.205, green: 0.212, blue: 0.231, alpha: 1),
    CGColor(srgbRed: 0.090, green: 0.094, blue: 0.106, alpha: 1),
] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: tile.maxY),
                       end: CGPoint(x: 0, y: tile.minY), options: [])

// The notebook, centred by its visible bounds (477x493 at +11+17 of 512).
let src = CGFloat(artImage.width) / 512
let ink = CGRect(x: 11 * src, y: 17 * src, width: 477 * src, height: 493 * src)
let height: CGFloat = mac ? 640 : 560
let scale = height / ink.height
let drawn = CGRect(x: size / 2 - (ink.midX * scale),
                   y: size / 2 - ((CGFloat(artImage.height) - ink.midY) * scale),
                   width: CGFloat(artImage.width) * scale, height: CGFloat(artImage.height) * scale)
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 30,
              color: CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 0.55))
ctx.draw(artImage, in: drawn)
ctx.restoreGState()

if mac {
    // Hairline edge so the tile holds its shape on a dark Dock.
    ctx.saveGState()
    ctx.setStrokeColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 0.10))
    ctx.setLineWidth(2)
    ctx.addPath(shape)
    ctx.clip()
    ctx.addPath(shape)
    ctx.strokePath()
    ctx.restoreGState()
}

let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
