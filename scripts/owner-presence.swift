import Foundation
import LocalAuthentication

let context = LAContext()
let permitted = DispatchSemaphore(value: 0)
var authenticated = false
let reasons = [
    "designate": "Designate the selected FIRSTCUT account as the workspace owner.",
    "revoke": "Revoke FIRSTCUT owner access and its active sessions.",
    "authorize": "Issue a verification code for the FIRSTCUT owner dashboard.",
    "recover": "Issue a password recovery code for the FIRSTCUT owner account."
]
guard CommandLine.arguments.count == 2, let reason = reasons[CommandLine.arguments[1]] else { exit(1) }
context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, _ in
    authenticated = success
    permitted.signal()
}
let result = permitted.wait(timeout: .now() + 90)
exit(result == .success && authenticated ? 0 : 1)
