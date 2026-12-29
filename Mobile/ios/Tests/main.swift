import Foundation

let rules = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
let server = try ServerAddress("https://bot.example.ts.net")
var ran = 0
var failed = 0
for line in rules.split(separator: "\n") where !line.hasPrefix("#") {
    let row = line.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
    let got: String
    switch row[0] {
    case "address":
        do {
            let address = try ServerAddress(row[1])
            got = (address.isTailnet ? "tailnet " : "custom ") + address.origin
        } catch { got = error.rawValue }
    case "link": got = server.destination(of: row[1]).rawValue
    default: got = "unknown kind"
    }
    ran += 1
    if got != row[2] {
        failed += 1
        print("FAIL \(row[0]) \(row[1]): expected \(row[2]), got \(got)")
    }
}
print("\(ran - failed) of \(ran) address rules passed.")
exit(failed == 0 && ran > 0 ? 0 : 1)
