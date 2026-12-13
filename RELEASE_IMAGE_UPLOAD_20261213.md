# 2026-12-13 スマホ画像送信の修正

決済ボタン押下後の Unexpected token R / Request En... is not valid JSON というスクリーンショットを受けて対応。アプリの画像上限8MiBに対し、Vercel標準のリクエスト上限4.5MBを超える元画像をそのままmultipartで送る経路があり、プロキシの非JSON応答を無条件にJSONとして解析していた。実際の顧客画像や本番リクエストログは取得していないため、その試行のHTTPステータスを直接観測したわけではない。参考：https://vercel.com/docs/errors/function_payload_too_large 。

- 全画像送信（1枚目の元画像・切り抜き・追加画像）で3,500,000bytesを超える場合はブラウザで縮小/再圧縮。最長辺3072pxから品質・寸法を段階的に調整する。小さい画像はそのまま送る。入力上限8MiB、解像度上限40MPは維持。大きなPNG/WebPの透過はWebPで保持。調整できなければ送信前に停止。
- 413と非JSON/不正な応答には利用者向けメッセージを表示。新しい案内は18言語。失敗時に投稿フォームを保持し、決済の応答が不明な場合は同じ決済要求を再利用する。
- サーバーの画像検証・EXIF除去、決済API、DB、MFA、環境変数、料金プランは変更していない。

自動テスト261件成功。本番用ビルド成功。追加モジュールのESLint成功。最終差分後の投稿・画像テスト12件成功。390pxの実Chromeで約5.6MBの合成JPEG（EXIF回転あり）2枚を選択し、3回の画像送信が全てmultipart込み4.5MB未満・画像3.5MB以下で決済画面まで到達。413および決済HTMLエラーを再現し、入力保持・再試行・同じ決済ID再利用・再アップロード抑制を確認。ページ例外0件。外部APIは全て試験データに置き換えており、本番投稿や実決済の完了を確認したものではない。

証跡：review-artifacts/image-upload/evidence.json、test-results-image-upload-fix.txt、build-results-image-upload-fix.txt、lint-image-upload-fix.txt。公開前の8ファイルで既存秘密値の混入0。
