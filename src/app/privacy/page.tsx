import { socialDownloadsEnabled } from "@/lib/video/config";
import PageStructuredData from "@/components/shared/PageStructuredData";
import { withPageMetadata } from "@/lib/page-metadata";
import { Cookie, Database, Eye, Lock, Mail, Shield } from "lucide-react";
import { Metadata } from "next";

export const metadata: Metadata = withPageMetadata("/privacy", {
  title: "Privacy Policy",
  description: "Learn about how UtilByte protects your privacy and handles your data. We believe in transparency and user control.",
  keywords: "privacy policy, data protection, user privacy, UtilByte privacy",
  openGraph: {
    title: "Privacy Policy | UtilByte",
    description: "Learn about how UtilByte protects your privacy and handles your data.",
    type: "website",
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    title: "Privacy Policy | UtilByte",
    description: "Learn about how UtilByte protects your privacy and handles your data.",
  },
  alternates: {
    canonical: "/privacy",
  },
});

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <PageStructuredData route="/privacy" name={String(metadata.title)} description={metadata.description!} type="WebPage" />
      {/* Header */}
      <div className="border-b border-border bg-gradient-to-b from-transparent to-violet-50/30 dark:to-violet-950/10">
        <div className="container mx-auto px-4 py-16 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <div className="inline-flex items-center gap-3 rounded-full bg-violet-500/10 border border-violet-500/20 px-4 py-2 text-sm font-medium text-violet-600 dark:text-violet-400 mb-6">
              <Shield className="h-4 w-4" />
              Privacy First
            </div>
            <h1 className="font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              Privacy Policy
            </h1>
            <p className="mt-6 text-lg text-muted-foreground leading-relaxed">
              Your privacy is our top priority. This policy explains how we collect, use, and protect your information.
            </p>
            <p className="mt-4 text-sm text-muted-foreground">
              Last updated: October 19, 2026
            </p>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="container mx-auto px-4 py-16 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="prose prose-neutral dark:prose-invert max-w-none">
            {/* Introduction */}
            <section className="mb-12">
              <h2 className="flex items-center gap-3 font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                <Eye className="h-6 w-6 text-violet-500" />
                Introduction
              </h2>
              <p className="text-muted-foreground leading-relaxed mb-4">
                At UtilByte, we are committed to protecting your privacy and ensuring the security of your personal information.
                This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our website and services.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                By using UtilByte, you agree to the collection and use of information in accordance with this policy.
              </p>
            </section>

            <section className="mb-12 rounded-xl border p-5">
              <h2 className="mb-3 text-xl font-semibold">Tool processing and optional measurements</h2>
              <p className="mb-3 text-muted-foreground">Each tool explains whether it processes locally, connects directly to an endpoint, or uses a hosted service. Request Catcher stores requests and Local Proxy can forward them; clearing a bin removes its request rows but does not control provider logs or backups. No automatic expiry is implemented in the supplied service code.</p>
              <p className="mb-3 text-muted-foreground">Pins, recent tool IDs, and layout preferences are stored in your browser. Tool inputs are not saved in those preferences. Explicit transfers between local JSON tools are held briefly in memory and are not placed in URLs.</p>
              <p className="text-muted-foreground">Optional tool-outcome metrics use tool IDs, fixed event and error names, and coarse size/duration buckets. They do not include input, filenames, tokens, free-text searches, or copied results. Sentry session replay, console capture, and error-event delivery are disabled. Microsoft Clarity behavior analytics and other site integrations are described below.</p>
            </section>

            <section className="mb-12 rounded-xl border p-5">
              <h2 className="mb-3 text-xl font-semibold">MCP, contact and feedback</h2>
              <p className="mb-3 text-muted-foreground">Connecting an assistant to MCP sends protocol requests to UtilByte. Text supplied to formatting and conversion operations is processed on our server. The MCP handler does not intentionally persist or log input or output; hosting providers may retain standard request metadata. Your assistant provider has its own data practices. For local processing, use the browser tool instead.</p>
              <p className="text-muted-foreground">Contact messages and tool feedback are forwarded to our Slack workspace so we can respond or improve the tools. Feedback includes the comment and tool page, not the tool’s input or selected files. Please omit sensitive information from comments. Messages may remain in Slack until removed; no automatic deletion period is implemented.</p>
            </section>

            {/* Information We Collect */}
            <section className="mb-12">
              <h2 className="flex items-center gap-3 font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                <Database className="h-6 w-6 text-violet-500" />
                Information We Collect
              </h2>

              <h3 className="font-semibold text-lg text-foreground mb-4">Information You Provide</h3>
              <ul className="list-disc list-inside text-muted-foreground space-y-2 mb-6">
                <li>Files selected in local image and PDF tools are processed in your browser, rather than collected as uploads.</li>
                <li>Video Downloader &amp; Player plays local files on your device. {socialDownloadsEnabled && "When you submit a YouTube, TikTok, Instagram or Pinterest post, UtilByte sends the public link to its own server to retrieve the video and prepare an MP4. The server deletes temporary files when the transfer ends, fails or is cancelled. It keeps a short list of recent client addresses in memory for rate limiting. "}Direct links and embedded players connect to the video host, which can receive your IP address and request details and may use cookies. No third-party download service handles your link.</li>
                <li>Requests you submit using network tools are sent to the endpoints or hosted services used by those tools. The online compiler runs code in your browser and downloads the Python runtime when needed.</li>
                <li>Usage data and preferences</li>
                <li>Feedback and support requests</li>
              </ul>

              <h3 className="font-semibold text-lg text-foreground mb-4">Automatically Collected Information</h3>
              <ul className="list-disc list-inside text-muted-foreground space-y-2 mb-6">
                <li>IP address and geolocation data</li>
                <li>Browser type and version</li>
                <li>Device information</li>
                <li>Usage patterns and analytics data</li>
                <li>Cookies and similar technologies</li>
              </ul>

              <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <Cookie className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5" />
                  <div>
                    <h4 className="font-semibold text-amber-800 dark:text-amber-200">Cookies</h4>
                    <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                      We use cookies for analytics, for site functionality, and — on pages
                      that carry advertising — for ad serving and measurement. Third parties,
                      including Google, may place and read cookies on your browser, or use web
                      beacons or your IP address to collect information, as a result of ads
                      being served on this site. See{" "}
                      <a href="#advertising" className="underline underline-offset-2">Advertising</a>{" "}
                      below for the detail and for how to opt out. You can also control cookies
                      through your browser settings.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* How We Use Your Information */}
            <section className="mb-12">
              <h2 className="flex items-center gap-3 font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                <Lock className="h-6 w-6 text-violet-500" />
                How We Use Your Information
              </h2>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <h3 className="font-semibold text-lg text-foreground">Service Provision</h3>
                  <ul className="text-muted-foreground space-y-2">
                    <li>To provide and maintain our services</li>
                    <li>To process your files and generate results</li>
                    <li>To improve service performance</li>
                  </ul>
                </div>

                <div className="space-y-4">
                  <h3 className="font-semibold text-lg text-foreground">Analytics & Improvement</h3>
                  <ul className="text-muted-foreground space-y-2">
                    <li>To analyze usage patterns</li>
                    <li>To improve user experience</li>
                    <li>To develop new features</li>
                  </ul>
                </div>
              </div>
            </section>

            {/* Data Processing Location */}
            <section className="mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                Data Processing & Location
              </h2>

              <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-lg p-6">
                <div className="flex items-start gap-3">
                  <Shield className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h3 className="font-semibold text-emerald-800 dark:text-emerald-200 mb-2">
                      Processing Depends on the Tool
                    </h3>
                    <p className="text-emerald-700 dark:text-emerald-300 mb-4">
                      Image, PDF, text and video transformations run in your browser. Network tools send data to the endpoints described in each tool’s processing disclosure.
                    </p>
                    <div className="grid gap-4 md:grid-cols-2 text-sm">
                      <div>
                        <strong className="text-emerald-800 dark:text-emerald-200">Data Location:</strong>
                        <p className="text-emerald-700 dark:text-emerald-300">Your device for local tools; disclosed endpoints for network tools</p>
                      </div>
                      <div>
                        <strong className="text-emerald-800 dark:text-emerald-200">Processing:</strong>
                        <p className="text-emerald-700 dark:text-emerald-300">Browser, network or server-based MCP, as labeled</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Data Sharing */}
            <section className="mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                Data Sharing & Third Parties
              </h2>

              <div className="space-y-6">
                <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
                  <p className="text-red-800 dark:text-red-200 font-semibold mb-2">Local processing and third-party services</p>
                  <p className="text-red-700 dark:text-red-300 text-sm">
                    We do not sell or trade your personal information. Local file tools do not intentionally upload selected file contents. API Client,
                    Request Catcher, Local Proxy and WebSocket Client transmit data as disclosed. Analytics and advertising partners receive
                    standard technical data about your visit — described below.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-lg text-foreground mb-4">Analytics Services</h3>
                  <p className="text-muted-foreground mb-4">
                    Vercel Analytics is integrated for page analytics. Google Analytics and Tag Manager load when configured, with advertising and analytics storage denied by default until the configured consent system updates those signals. These services may collect technical information about your visit.
                  </p>
                  <p className="text-muted-foreground mb-4">
                    Microsoft Clarity is integrated for interaction analytics, heatmaps and session recordings. The page body, including tool inputs and results, is marked for Clarity content masking. Clarity receives technical visit and interaction data. Its analytics and advertising cookie storage defaults to denied, so it operates in a limited, cookieless mode unless a consent platform explicitly grants the corresponding Clarity permissions. Google consent signals alone do not grant Clarity storage permission.
                  </p>
                  <p className="text-sm text-muted-foreground mb-4">
                    Learn more in the{" "}
                    <a href="https://privacy.microsoft.com/privacystatement" target="_blank" rel="noopener noreferrer" className="text-violet-600 hover:text-violet-700">
                      Microsoft Privacy Statement
                    </a>.
                  </p>
                  <p className="text-sm text-muted-foreground">
                    For more information about how Google Analytics collects and processes data, please visit
                    <a href="https://policies.google.com/privacy" className="text-violet-600 hover:text-violet-700 ml-1">
                      Google's Privacy Policy
                    </a>.
                  </p>
                </div>

                <div id="advertising" className="scroll-mt-24">
                  <h3 className="font-semibold text-lg text-foreground mb-4">Advertising</h3>
                  <p className="text-muted-foreground mb-4">
                    UtilByte is free to use and is supported by advertising on some pages. We
                    work with Google, which uses the DoubleClick advertising cookie, and may
                    work with other advertising partners in future. Any additional partner will
                    be named here before it goes live.
                  </p>
                  <ul className="list-disc pl-6 space-y-2 text-muted-foreground mb-4">
                    <li>
                      Third party vendors, including Google, use cookies to serve ads based on a
                      user&apos;s prior visits to this website or other websites.
                    </li>
                    <li>
                      Google&apos;s use of advertising cookies enables it and its partners to serve
                      ads to you based on your visit to this site and/or other sites on the internet.
                    </li>
                    <li>
                      Advertising partners may also use web beacons, your IP address, or similar
                      identifiers to collect information as a result of ads being served here.
                    </li>
                    <li>
                      Ad serving never involves the files you process. Those stay in your browser.
                    </li>
                  </ul>
                  <h4 className="font-semibold text-foreground mb-2">How to opt out</h4>
                  <ul className="list-disc pl-6 space-y-2 text-muted-foreground mb-4">
                    <li>
                      Opt out of personalised advertising by Google at{" "}
                      <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer" className="text-violet-600 hover:text-violet-700">
                        Google Ads Settings
                      </a>.
                    </li>
                    <li>
                      Opt out of a third-party vendor&apos;s use of cookies for personalised
                      advertising at{" "}
                      <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer" className="text-violet-600 hover:text-violet-700">
                        www.aboutads.info
                      </a>{" "}
                      or, in Europe, at{" "}
                      <a href="https://www.youronlinechoices.eu/" target="_blank" rel="noopener noreferrer" className="text-violet-600 hover:text-violet-700">
                        youronlinechoices.eu
                      </a>.
                    </li>
                    <li>
                      Opting out of personalised advertising does not remove ads. You will still
                      see ads, they will simply be less relevant to you.
                    </li>
                  </ul>
                  <h4 className="font-semibold text-foreground mb-2">Consent in the EEA, UK and Switzerland</h4>
                  <p className="text-muted-foreground">
                    If you are visiting from the European Economic Area, the United Kingdom or
                    Switzerland, advertising requires a published Google-certified consent message
                    integrated with the IAB Transparency and Consent Framework. Advertising is
                    disabled by default until the operator completes that configuration. Google
                    analytics and advertising storage signals default to denied. On pages where
                    the consent message is available, use Privacy settings in the footer to
                    change or withdraw your choice. Contact us if you cannot access those controls.
                  </p>
                </div>
              </div>
            </section>

            {/* Data Security */}
            <section className="mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                Data Security
              </h2>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <h3 className="font-semibold text-foreground">Security Measures</h3>
                  <ul className="text-muted-foreground space-y-2">
                    <li>HTTPS encryption for all connections</li>
                    <li>Local file processing, with disclosed network and MCP services</li>
                    <li>Local file tools do not store your files on our servers; hosted developer tools handle submitted requests separately.</li>
                    <li>Regular security updates</li>
                  </ul>
                </div>

                <div className="space-y-4">
                  <h3 className="font-semibold text-foreground">Your Responsibility</h3>
                  <ul className="text-muted-foreground space-y-2">
                    <li>Use strong passwords</li>
                    <li>Keep your browser updated</li>
                    <li>Be cautious with file uploads</li>
                    <li>Report security concerns</li>
                  </ul>
                </div>
              </div>
            </section>

            {/* Your Rights */}
            <section className="mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                Your Rights
              </h2>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <h3 className="font-semibold text-foreground">Access & Control</h3>
                  <ul className="text-muted-foreground space-y-2 text-sm">
                    <li>Access your personal data</li>
                    <li>Correct inaccurate information</li>
                    <li>Delete your data</li>
                    <li>Object to processing</li>
                  </ul>
                </div>

                <div className="space-y-3">
                  <h3 className="font-semibold text-foreground">Additional Rights</h3>
                  <ul className="text-muted-foreground space-y-2 text-sm">
                    <li>Data portability</li>
                    <li>Withdraw consent</li>
                    <li>Lodge complaints</li>
                    <li>Opt-out of analytics</li>
                  </ul>
                </div>
              </div>
            </section>

            {/* Contact Information */}
            <section className="mb-12">
              <h2 className="flex items-center gap-3 font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                <Mail className="h-6 w-6 text-violet-500" />
                Contact Us
              </h2>

              <p className="text-muted-foreground mb-6">
                If you have any questions about this Privacy Policy or our data practices, please contact us:
              </p>

              <div className="bg-violet-50 dark:bg-violet-950/20 border border-violet-200 dark:border-violet-800 rounded-lg p-6">
                <div className="space-y-3">
                  <p className="text-violet-800 dark:text-violet-200">
                    <strong>Email:</strong> privacy@utilbyte.app
                  </p>
                  <p className="text-violet-800 dark:text-violet-200">
                    <strong>Response Time:</strong> We aim to respond within 48 hours
                  </p>
                  <p className="text-violet-800 dark:text-violet-200">
                    <strong>Updates:</strong> We will notify users of significant policy changes
                  </p>
                </div>
              </div>
            </section>

            {/* Changes to Policy */}
            <section>
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-6">
                Changes to This Policy
              </h2>

              <p className="text-muted-foreground mb-4">
                We may update this Privacy Policy from time to time. We will notify you of any changes by:
              </p>

              <ul className="list-disc list-inside text-muted-foreground space-y-2 mb-6">
                <li>Posting the new Privacy Policy on this page</li>
                <li>Updating the "Last updated" date</li>
                <li>Sending an email notification (if applicable)</li>
              </ul>

              <p className="text-muted-foreground">
                We recommend checking this page periodically for any changes.
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
