import {
	platformIcon,
	platforms,
	systems,
	type Platform,
} from "./platforms.ts";

const arrow = '<span class="arrow" aria-hidden="true">→</span>';
function slide(name: Platform, app: boolean) {
	const os = platforms[name];
	const mac = name === "mac";
	const account = app
		? `<a class="primary" href="https://app.vodloot.com/#desktop">Open account ${arrow}</a>`
		: `<a class="primary" href="/testers.html#${name}">Request an invite ${arrow}</a>`;
	return `<div id="${name}" class="platform-slide">
 <section class="hero download-guide">
 <div class="download-copy">
 <p class="mono light">Private beta</p>
 <h2>VODLoot <em>for ${os.label}</em></h2>
 <p class="intro">${mac ? "Turn a recording into a shortlist on your Mac. Review the transcript, trim a highlight and export it without uploading your footage." : "Find highlights in a long recording on your PC. Transcribe, trim and export a single clip or a sequence without uploading your footage."}</p>
 <p class="download-platform">${os.system} <span aria-hidden="true">·</span> ${mac ? "Apple silicon" : "Intel or AMD"} <span aria-hidden="true">·</span> <span class="login">${os.disk}</span></p>
 <div class="actions">${account}<a class="secondary" href="/#sample">Explore sample</a></div>
 <p class="caption">Public downloads are closed. ${app ? "" : "We’re preparing invitations. "}Testers get free Pro access without a card.</p>
 </div>
 <figure class="download-preview">
 <a href="/${os.image}" aria-label="View the full-size ${os.caption}"><img src="/${os.image}" alt="Radar on ${os.label} showing three suggested cuts from the original sample transcript" width="2880" height="1782"></a>
 <figcaption class="spread"><span>Radar · ${os.caption}</span><a href="/${os.image}">Full size <span aria-hidden="true">↗</span></a></figcaption>
 </figure></section>
 <section class="workflow" id="${mac ? "mac-setup" : "setup"}">
 <div><p class="mono light">For invited testers</p><h2>Set up your ${mac ? "Mac" : "PC"}</h2>
 <p>${os.requirements} Leave at least 4 GiB free after installation, plus room for recordings and exports.</p>
 <p><a href="/support.html#access">Help with an invitation</a></p></div>
 <ol>
 <li><span class="time">01</span><div><h3>Use your invitation</h3>
 <p>While signed out, open your one-time invitation within 24 hours. Register with the invited email. Check that ${app ? '<a href="https://app.vodloot.com/#desktop">Desktop</a>' : "<strong>Desktop</strong>"} shows free Pro access.</p></div></li>
 <li><span class="time">02</span><div><h3>Check the ${mac ? "disk image" : "installer"}</h3>
 <p>In Desktop, select <strong>Download for ${os.label}</strong>, then <strong>Check downloaded file</strong>. Choose the saved ${mac ? "disk image" : "installer"}. ${os.safety} If verification fails, <a href="/support.html#contact">contact support</a> and keep the file closed.</p>
 <p>${mac ? "If all checks pass, open the disk image, drag VODLoot to Applications, eject the image and open VODLoot from Applications." : "If all checks pass, run Setup in your own Windows account. Stop if Windows asks for administrator access."}</p></div></li>
 <li><span class="time">03</span><div><h3>Link your device</h3>
 <p>On your ${mac ? "Mac" : "PC"}, open VODLoot and choose <strong>License → Connect account</strong>. Sign in if your browser asks. Choose <strong>Approve this device</strong> within 10 minutes only if the codes match. Return to VODLoot. Pro activates automatically.</p>
 <p><a href="#manual-link">Browser didn’t open?</a></p></div></li>
 </ol></section></div>`;
}

export function download(app = false) {
	return `<div class="platform-rail">
 <h1>Windows &amp; Mac</h1>
 <div class="platform-switch" aria-label="Choose a platform" role="group">
 ${systems.map((name) => `<a id="tab-${name}" href="#${name}">${platformIcon(name)}${platforms[name].label}</a>`).join("")}
 </div></div>
 ${systems.map((name) => slide(name, app)).join("")}
 <section class="download-help" aria-labelledby="compatibility">
 <h2 id="compatibility">Before you install</h2>
 <details><summary>Will it work on my computer?</summary><p>Choose <a href="#windows">Windows</a> or <a href="#mac">Mac</a> above to check the requirements. You’ll need internet access for activation and to renew your license at least once every 24 hours.</p></details>
 <details><summary>What happens to my recordings?</summary><p>The app processes media on your computer. Keep your source recordings for future edits. Desktop projects are stored locally and don’t sync to your web account. <a href="/privacy.html">Read about your data</a>.</p></details>
 <details><summary>What if my browser didn’t open?</summary><p id="manual-link">Choose <strong>Open browser again</strong> in VODLoot. To link manually, select <strong>Copy code</strong> and paste the 12-character code from your own app into ${app ? '<a href="https://app.vodloot.com/#desktop">Desktop</a>' : "the Desktop section"} of your web account. Choose <strong>Approve device</strong>. Never use a code someone sent you. If Pro hasn’t appeared, choose <strong>Refresh license</strong> in the app.</p></details>
 <details><summary>Can I move to another computer?</summary><p>You can link one computer at a time. In your web account, open Desktop and choose <strong>Unlink device</strong>. Choose <strong>Connect account</strong> in VODLoot on your new computer. Your projects stay on the previous computer even after uninstalling.</p></details>
 <details><summary>Do testers need a subscription?</summary><p>No. A tester invitation includes Pro during testing. It never starts a paid subscription. <a href="/pricing.html">Compare plan limits</a>.</p></details>
 <details><summary>What if Windows or macOS blocks the app?</summary><p>Cancel the installation, leave your security settings in place and <a href="/support.html#contact">contact support</a>. Include the message you see, without sharing your activation code or invitation.</p></details>
 </section>`;
}
