export interface Publication {
	projectId: string;
	momentId: string;
	platform: string;
	url: string;
	published: string;
	views: number;
	likes: number;
	comments: number;
	shares: number;
	retention: number | null;
	revision: number;
}

export const platforms = [
	"TikTok",
	"YouTube Shorts",
	"Instagram Reels",
	"Other",
];

export const metrics = {
	views: "Views",
	likes: "Likes",
	comments: "Comments",
	shares: "Shares",
	engagement: "Engagement",
	retention: "Retention",
};
export type Metric = keyof typeof metrics;

type Counts = Pick<Publication, "views" | "likes" | "comments" | "shares">;

export function engagement(counts: Counts) {
	return counts.views > 0
		? ((counts.likes + counts.comments + counts.shares) / counts.views) * 100
		: null;
}

export function summarize(posts: Publication[]) {
	const totals = { views: 0, likes: 0, comments: 0, shares: 0 };
	let retentionSum = 0;
	let measured = 0;
	for (const post of posts) {
		totals.views += post.views;
		totals.likes += post.likes;
		totals.comments += post.comments;
		totals.shares += post.shares;
		if (post.retention !== null) {
			retentionSum += post.retention;
			measured++;
		}
	}
	return {
		...totals,
		engagement: engagement(totals),
		retention: measured ? retentionSum / measured : null,
		measured,
	};
}

export function rankPosts(posts: Publication[], metric: Metric) {
	return posts
		.map((post) => ({
			post,
			value: metric === "engagement" ? engagement(post) : post[metric],
		}))
		.sort(
			(a, b) =>
				(b.value ?? -1) - (a.value ?? -1) ||
				b.post.published.localeCompare(a.post.published),
		);
}

export function postLink(value: string) {
	if (
		value.length > 2048 ||
		/[\s\\\p{Cc}]/u.test(value) ||
		!/^https:\/\/[^/]/i.test(value)
	)
		return null;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password
			? url.href
			: null;
	} catch {
		return null;
	}
}
