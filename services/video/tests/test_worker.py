from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import MagicMock, patch

from egress import PublicDownloader, allowed_url, allowed_media_url, public_ip
from worker import EXTRACTORS, VideoError, check_permissions, resolve


class NetworkPolicy(unittest.TestCase):
    def test_metadata_and_media_stay_on_provider(self):
        for provider, host, media in [
            ("Instagram", "www.instagram.com", "cdn1.fbcdn.net"),
            ("YouTube", "www.youtube.com", "rr.googlevideo.com"),
            ("TikTok", "vt.tiktok.com", "v19-webapp-prime.tiktok.com"),
            ("Pinterest", "pin.it", "v1.pinimg.com"),
        ]:
            self.assertTrue(allowed_url(provider, "https://" + host + "/"))
            self.assertTrue(allowed_media_url(provider, "https://" + media + "/path?a=b"))
            if provider != "TikTok":
                self.assertFalse(allowed_media_url(provider, "https://" + host + "/"))
            for bad in (f"http://{host}", f"https://{host}.example.org/", f"https://{host}@127.0.0.1",
                        f"https://x@{host}", f"https://{host}:8443/", "https://localhost/",
                        "https://[::1]/", "file:///etc/passwd", "data:text/html,blocked"):
                self.assertFalse(allowed_url(provider, bad))

    def test_public_destinations_only(self):
        for ip in ["10.0.0.1", "127.0.0.1", "169.254.169.254", "192.168.12.1", "::1", "fc00::2",
                   "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:0808:0808::1", "224.0.0.1"]:
            self.assertFalse(public_ip(ip))
        self.assertTrue(public_ip("8.8.8.8"))

    def test_socket_policy_rechecks_resolution_and_destination(self):
        # The audit hook intentionally lives for the whole process.
        code = """
from egress import install_guard, socket, sys
from unittest.mock import patch
with patch('socket.getaddrinfo', return_value=[(2,1,6,'',('8.8.8.8',443))]) as dns:
    install_guard('YouTube')
    socket.getaddrinfo('www.youtube.com', 443)
    sys.audit('socket.connect', None, ('8.8.8.8',443))
    dns.return_value = [(2,1,6,'',('127.0.0.1',443))]
    rejected = 0
    for operation in [
        lambda: socket.getaddrinfo('www.youtube.com',443),
        lambda: socket.getaddrinfo('www.youtube.com',80),
        lambda: socket.getaddrinfo('example.org',443),
        lambda: sys.audit('socket.connect', None, ('127.0.0.1',443)),
        lambda: sys.audit('socket.connect', None, ('8.8.8.8',80))
    ]:
        try:
            operation()
        except PermissionError:
            rejected += 1
    assert rejected == 5
"""
        subprocess.run([sys.executable, "-B", "-c", code], cwd=Path(__file__).resolve().parents[1],
                       timeout=15, check=True)

    def test_reject_before_network(self):
        with PublicDownloader("Instagram") as dl:
            with patch("egress.YoutubeDL.urlopen") as send:
                with self.assertRaises(PermissionError):
                    dl.urlopen("https://www.youtube.com/")
                dl.media_only = True
                with self.assertRaises(PermissionError):
                    dl.urlopen("https://www.instagram.com/")
                send.assert_not_called()


class PublicPosts(unittest.TestCase):
    def test_instagram_share_becomes_a_single_canonical_reel(self):
        dl = MagicMock(provider="Instagram")
        dl.urlopen.return_value.__enter__.return_value.url = "https://www.instagram.com/reel/Example123/?ref=private"
        dl.extract_info.return_value = {"title": "Reel"}
        self.assertEqual(resolve(dl, "https://www.instagram.com/share/Example42"), {"title": "Reel"})
        self.assertEqual(dl.extract_info.call_args.args, ("https://www.instagram.com/reel/Example123/",))
        self.assertFalse(dl.extract_info.call_args.kwargs["process"])

    def test_share_cannot_change_site_or_fall_through_to_generic(self):
        for target in ["https://youtu.be/Ab_12-34567", "https://www.instagram.com/accounts/login/",
                       "https://www.instagram.com/share/Example42", "https://example.org/video.mp4"]:
            dl = MagicMock(provider="Instagram")
            dl.urlopen.return_value.__enter__.return_value.url = target
            with self.assertRaises(VideoError):
                resolve(dl, "https://www.instagram.com/share/Example42")
            dl.extract_info.assert_not_called()

    def test_instagram_marks_music_before_choosing_tracks(self):
        extractor = EXTRACTORS["Instagram"]()
        with patch("worker.InstagramIE._extract_product_media", side_effect=lambda _media: {}):
            for clips in [{"music_info": {"music_asset_info": {"id": "test"}}},
                          {"music_info": {"music_consumption_info": {"should_mute_audio": True}}}]:
                result = extractor._extract_product_media({"clips_metadata": clips})
                self.assertTrue(result["omit_music"])
            self.assertNotIn("omit_music", extractor._extract_product_media({
                "clips_metadata": {"original_sound_info": {"id": "creator"}}}))
            with self.assertRaisesRegex(VideoError, "restricted"):
                extractor._extract_product_media({"user": {"is_private": True}})

    def test_provider_disables_downloads(self):
        for flags in [{"can_download": False}, {"downloadDisabled": True}, {"is_private": True},
                      {"downloadAllowed": False}, {"is_downloadable": False}]:
            with self.assertRaisesRegex(VideoError, "restricted"):
                check_permissions(flags)
        with self.assertRaisesRegex(VideoError, "restricted"):
            EXTRACTORS["TikTok"]()._parse_aweme_video_web({"item_control": {"can_download": False}})
