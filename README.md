![Museum of Unsupervised Human Brains — pixel ruins frame the tweet announcing ChatGPT](docs/museum.png)

**Pre-AI** is a community archive of the internet before ChatGPT. Every post must predate [Sam Altman’s announcement](https://x.com/sama/status/1598038815599661056) on **November 30, 2022**.

**[Visit the museum ↗](https://humansdidthis.pages.dev)** · [Hall of Fame](https://humansdidthis.pages.dev/hall-of-fame)

## How it works

- **Explore** Twitter, Instagram, Reddit, YouTube, TikTok and Stack Exchange without an account.
- **Nominate** a post with just its link. The museum checks for duplicates and looks up the author and date before a curator reviews it.
- **Second** a find once per Google account. With five votes, it qualifies for the Hall of Fame. A curator chooses the winners and awards each a pixel trophy and a title.

The opening collection has **104 finds across six platforms**. Each platform features a different curator pick every day. Vote totals appear once five collectors have seconded a find.

## Hall of Fame

![Pixel trophies for The Fiscal Irresponsibility Award, Outstanding Commitment to the Bit and Most Influential Breakfast](docs/hall-of-fame.png)

<p align="center">
  <a href="https://x.com/dril/status/384408932061417472">The candle budget</a> ·
  <a href="https://www.reddit.com/r/tifu/comments/2tdbig/">The potato incident</a> ·
  <a href="https://www.instagram.com/p/BsOGulcndj-/">The world record egg</a>
</p>

## Run locally

Use Node.js 24 or 25 with npm.

```sh
npm ci
npm run dev
```

Open [localhost:8788](http://localhost:8788) to browse 104 opening finds. [Set up Google sign-in](docs/guide.md#google-sign-in) to submit, vote or report a post.

**Built with** React, TypeScript, Vite, Cloudflare Pages Functions and D1.

[Curator guide](docs/guide.md#curation) · [Tests](docs/guide.md#tests) · [Cloudflare deployment](docs/guide.md#cloudflare-deployment) · [Credits](docs/guide.md#file-guide-and-credits)
