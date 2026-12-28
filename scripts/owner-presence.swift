import Foundation
import LocalAuthentication

let context = LAContext()
let permitted = DispatchSemaphore(value: 0)
var authenticated = false
let reasons = [
    "designate": "Designate the selected VODLoot account as the workspace owner.",
    "revoke": "Revoke VODLoot owner access and its active sessions.",
    "authorize": "Issue a verification code for the VODLoot owner dashboard.",
    "recover": "Issue a password recovery code for the VODLoot owner account."
]
guard CommandLine.arguments.count == 2, let reason = reasons[CommandLine.arguments[1]] else { exit(1) }
context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, _ in
    authenticated = success
    permitted.signal()
}
let result = permitted.wait(timeout: .now() + 90)
exit(result == .success && authenticated ? 0 : 1)
