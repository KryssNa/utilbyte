import unittest

from links import parse_link


class ProviderLinkTests(unittest.TestCase):
    def test_canonical_links(self):
        youtube = "https://www.youtube.com/watch?v=Ab_12-34567"
        tiktok = "https://www.tiktok.com/share/video/123456789"
        pin = "https://www.pinterest.com/pin/123456/"
        for provider, expected, variants in [
            ("YouTube", youtube, [
                "HTTPS://YOUTU.BE/Ab_12-34567?t=90", "m.youtube.com/shorts/Ab_12-34567/",
                "music.youtube.com/watch?list=abc&v=Ab_12-34567#t=5", "youtube.com/live/Ab_12-34567",
                "www.youtube-nocookie.com/embed/Ab_12-34567", "youtube.com/v/Ab_12-34567",
            ]),
            ("TikTok", tiktok, [
                "m.tiktok.com/v/123456789.html", "www.tiktok.com/player/v1/123456789",
                "tiktok.com/embed/v2/123456789", "tiktok.com/share/video/123456789/?lang=en",
            ]),
            ("TikTok", "https://www.tiktok.com/@a.b/video/123456789", ["tiktok.com/@a.b/video/123456789?ref=abc"]),
            ("Instagram", "https://www.instagram.com/share/Example12", ["instagram.com/share/Example12/?igsh=secret"]),
            ("Instagram", "https://www.instagram.com/share/reel/Example12", ["instagram.com/share/reel/Example12/"]),
            ("Instagram", "https://www.instagram.com/reel/Test_12/", [
                "instagr.am/user.a/reels/Test_12/?igsh=abc", "instagram.com/reel/Test_12/embed/",
            ]),
            ("Instagram", "https://www.instagram.com/p/abc-1/", ["m.instagram.com/p/abc-1"]),
            ("Instagram", "https://www.instagram.com/tv/abc-1/", ["instagram.com/tv/abc-1/"]),
            ("Pinterest", pin, [
                "uk.pinterest.com/pin/a-title--123456/?utm_source=abc",
                "pinterest.co.uk/pin/123456", "www.pinterest.com.br/pin/123456/",
            ]),
        ]:
            for value in [expected, *variants]:
                with self.subTest(value=value):
                    self.assertEqual(parse_link(value), (provider, expected))

    def test_short_links_keep_only_the_provider_token(self):
        for host_path in ["vm.tiktok.com/ABC123/", "vt.tiktok.com/Ab_12", "www.tiktok.com/t/ABC123/", "pin.it/Ab-12"]:
            with self.subTest(host_path=host_path):
                provider = "Pinterest" if host_path.startswith("pin.it") else "TikTok"
                self.assertEqual(parse_link(host_path + "?ref=abc#foo"), (provider, "https://" + host_path))

    def test_rejects_unsafe_or_ambiguous_inputs(self):
        for value in [
            None, 1, "", "a" * 4097, "//youtu.be/Ab_12-34567", "http://youtu.be/Ab_12-34567",
            "https:youtu.be/Ab_12-34567", "file:///tmp/movie", "https://[::1]/", "https://127.0.0.1/",
            "https://user:pwd@youtu.be/Ab_12-34567", "https://youtu.be@evil.org/Ab_12-34567",
            "https://youtu.be:8080/Ab_12-34567", "https://youtu.be.evil.org/Ab_12-34567",
            "https://you\ntu.be/Ab_12-34567", "https://evil.org\\@youtu.be/Ab_12-34567",
            "youtube.com/watch?v=Ab_12-34567&v=12345678901", "youtube.com/watch?v=Ab_12-3456é",
            "youtube.com/playlist?list=abc", "youtube.com/redirect?q=https://example.org",
            "youtu.be/Ab_12-34567/extra", "youtu.be/short", "instagram.com/profile/",
            "instagram.com/reel/abc%2F123", "tiktok.com/@handle", "tiktok.com/t/../../abc",
            "vm.tiktok.com/abc/extra", "tiktok.com/share/video/123", "pin.it/ab",
            "pinterest.com/board/123456", "pinterest.com.evil.org/pin/123456/",
            "vimeo.com/123456", "example.org/movie.mp4", "instagram.com/share/abc",
            "instagram.com/share/reel/Example12/invalid", "instagram.com/share/a%2fb123",
        ]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_link(value)
