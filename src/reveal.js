// @ts-check
// Leave content visible until it enters. A missing script or observer, a jump
// link, or a motion preference should never make a section inaccessible.
export const motion = matchMedia("(prefers-reduced-motion: no-preference)");

/**
 * @param {ParentNode} root
 * @param {string} selector
 */
export function reveal(root, selector) {
	if (!motion.matches || !("IntersectionObserver" in window)) return;
	const observer = new IntersectionObserver((entries) => {
		for (const { target, isIntersecting } of entries) {
			if (!isIntersecting) continue;
			observer.unobserve(target);
			if (motion.matches && target.isConnected)
				target.classList.add("motion-enter");
		}
	});
	// Start the opening group before the first observer callback to avoid
	// painting the finished timeline for a frame and then drawing it again.
	const targets = Array.from(root.querySelectorAll(selector));
	const opening = targets.slice(0, 10).filter((element) => {
		const rect = element.getBoundingClientRect();
		return rect.top < innerHeight && rect.bottom > 0;
	});
	for (const element of targets) {
		if (opening.includes(element)) element.classList.add("motion-enter");
		else observer.observe(element);
	}
	return () => observer.disconnect();
}
