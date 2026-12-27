import {campaignCatalogRows} from "./i18n-campaign-catalog";
import {siteInformationCatalogRows} from "./i18n-site-information-catalog";
import { postTextCatalogRows } from "./i18n-post-text-catalog";
import { uploadCatalogRows } from "./i18n-upload-catalog";
import { extraCatalogRows } from "./i18n-extra-catalog";
import { navigationCatalogRows } from "./i18n-navigation-catalog";
// App-authored interface text. Public posts are translated separately, never saved over originals.
// Columns: English, simplified Chinese, traditional Chinese, Korean, Spanish, French, German, Portuguese.
const baseRows = `
言語|Language|语言|語言|언어|Idioma|Langue|Sprache|Idioma
その他|Other|其他|其他|기타|Otro|Autre|Andere|Outro
新着|NEW|最新|最新|최신|NUEVO|NOUVEAU|NEU|NOVO
閲覧|views|次浏览|次瀏覽|조회|visitas|vues|Aufrufe|visualizações
無料|Free|免费|免費|무료|Gratis|Gratuit|Kostenlos|Grátis
名無し|Anonymous|匿名|匿名|익명|Anónimo|Anonyme|Anonym|Anônimo
リリース記念：通常1日無料|Launch offer: standard 1 day free|上线优惠：普通1天免费|上線優惠：一般1天免費|출시 기념: 일반 1일 무료|Oferta de lanzamiento: 1 día estándar gratis|Offre de lancement : 1 jour standard gratuit|Startangebot: 1 Tag Standard kostenlos|Oferta de lançamento: 1 dia padrão grátis
通常{count}日|Standard · {count} days|普通 · {count}天|一般 · {count}天|일반 · {count}일|Estándar · {count} días|Standard · {count} jours|Standard · {count} Tage|Padrão · {count} dias
通常1日|Standard · 1 day|普通 · 1天|一般 · 1天|일반 · 1일|Estándar · 1 día|Standard · 1 jour|Standard · 1 Tag|Padrão · 1 dia
プレミアム{count}日|Premium · {count} days|高级 · {count}天|進階 · {count}天|프리미엄 · {count}일|Prémium · {count} días|Premium · {count} jours|Premium · {count} Tage|Premium · {count} dias
プレミアム1日|Premium · 1 day|高级 · 1天|進階 · 1天|프리미엄 · 1일|Prémium · 1 día|Premium · 1 jour|Premium · 1 Tag|Premium · 1 dia
{amount}円|JPY {amount}|{amount}日元|{amount}日圓|{amount}엔|{amount} JPY|{amount} JPY|{amount} JPY|{amount} JPY
残り{count}/1024|Available {count}/1024|剩余{count}/1024|剩餘{count}/1024|남은 셀 {count}/1024|Disponibles {count}/1024|Disponibles {count}/1024|Frei {count}/1024|Disponíveis {count}/1024
■ 決済手続き中|■ Checkout in progress|■ 正在付款|■ 付款中|■ 결제 진행 중|■ Pago en curso|■ Paiement en cours|■ Zahlung läuft|■ Pagamento em andamento
決済手続き中|Checkout in progress|正在付款|付款中|결제 진행 중|Pago en curso|Paiement en cours|Zahlung läuft|Pagamento em andamento
編集中|Editing|正在编辑|編輯中|편집 중|Editando|Modification en cours|In Bearbeitung|Editando
ほかのユーザーが編集中|Another user is editing|其他用户正在编辑|其他使用者正在編輯|다른 사용자가 편집 중|Otro usuario está editando|Un autre utilisateur modifie cette case|Eine andere Person bearbeitet diese Zelle|Outro usuário está editando
空き状況を取得中…|Loading availability…|正在加载空位…|正在載入空位…|빈 셀을 불러오는 중…|Cargando disponibilidad…|Chargement des disponibilités…|Verfügbarkeit wird geladen…|Carregando disponibilidade…
新着順・横4列で閲覧|Newest first · 4 columns|最新优先 · 每行4列|最新優先 · 每行4欄|최신순 · 가로 4열|Más recientes · 4 columnas|Plus récents · 4 colonnes|Neueste zuerst · 4 Spalten|Mais recentes · 4 colunas
スマホの閲覧モード|Mobile viewing mode|手机浏览模式|手機瀏覽模式|모바일 보기 모드|Modo de vista móvil|Mode d’affichage mobile|Mobile Ansicht|Modo de visualização móvel
通常の盤面に戻る|Back to the board|返回普通看板|返回一般看板|일반 보드로 돌아가기|Volver al tablero|Retour au tableau|Zurück zum Spielfeld|Voltar ao painel
片手モード（4列）|One-hand mode (4 columns)|单手模式（4列）|單手模式（4欄）|한 손 모드 (4열)|Modo con una mano (4 columnas)|Mode à une main (4 colonnes)|Einhandmodus (4 Spalten)|Modo com uma mão (4 colunas)
↑ 先頭|↑ Top|↑ 顶部|↑ 頂端|↑ 맨 위|↑ Inicio|↑ En haut|↑ Nach oben|↑ Início
24時間閲覧ランキング(TOP20)|Most viewed in 24 hours (Top 20)|24小时浏览排行（前20）|24小時瀏覽排行（前20）|24시간 조회 순위 (상위 20)|Más vistos en 24 horas (20 primeros)|Les plus vus en 24 h (Top 20)|Meistgesehen in 24 Stunden (Top 20)|Mais vistos em 24 horas (Top 20)
まだ閲覧がありません|No views yet|暂无浏览|尚無瀏覽|아직 조회가 없습니다|Aún no hay visitas|Aucune vue pour le moment|Noch keine Aufrufe|Ainda não há visualizações
投稿者：|Posted by: |发布者：|發文者：|작성자: |Autor: |Auteur : |Verfasst von: |Autor: 
コメント|Comments|评论|留言|댓글|Comentarios|Commentaires|Kommentare|Comentários
コメント欄はオフです|Comments are disabled|评论已关闭|留言已關閉|댓글이 꺼져 있습니다|Los comentarios están desactivados|Les commentaires sont désactivés|Kommentare sind deaktiviert|Os comentários estão desativados
コメント欄オフ|Disable comments|关闭评论|關閉留言|댓글 끄기|Desactivar comentarios|Désactiver les commentaires|Kommentare deaktivieren|Desativar comentários
名前（10文字まで・未入力なら名無し）|Name (up to 10 characters; blank for anonymous)|名字（最多10字，留空则匿名）|名字（最多10字，留空則匿名）|이름 (최대 10자, 비우면 익명)|Nombre (hasta 10 caracteres; vacío para anónimo)|Nom (10 caractères max. ; vide pour anonyme)|Name (max. 10 Zeichen; leer für anonym)|Nome (até 10 caracteres; vazio para anônimo)
コメント本文（150文字まで）|Comment (up to 150 characters)|评论（最多150字）|留言（最多150字）|댓글 내용 (최대 150자)|Comentario (hasta 150 caracteres)|Commentaire (150 caractères max.)|Kommentar (max. 150 Zeichen)|Comentário (até 150 caracteres)
投稿中…|Posting…|正在发布…|正在發布…|게시 중…|Publicando…|Publication…|Wird veröffentlicht…|Publicando…
コメント投稿|Post comment|发布评论|送出留言|댓글 게시|Publicar comentario|Publier le commentaire|Kommentar senden|Publicar comentário
投稿者削除|Delete own post|删除自己的帖子|刪除自己的貼文|내 게시물 삭제|Eliminar mi publicación|Supprimer ma publication|Eigenen Beitrag löschen|Excluir minha publicação
管理者削除|Admin delete|管理员删除|管理員刪除|관리자 삭제|Eliminar como administrador|Suppression administrateur|Als Administrator löschen|Excluir como administrador
新規投稿|New post|新建帖子|新增貼文|새 게시물|Nueva publicación|Nouvelle publication|Neuer Beitrag|Nova publicação
フォームに戻る|Back to form|返回表单|返回表單|양식으로 돌아가기|Volver al formulario|Retour au formulaire|Zurück zum Formular|Voltar ao formulário
入力内容を保持しています。別の空きセルを選んでください。|Your draft is saved. Choose another available cell.|已保留输入内容。请选择其他空位。|已保留輸入內容。請選擇其他空位。|입력을 유지했습니다. 다른 빈 셀을 선택하세요.|Se conserva el borrador. Elige otra casilla libre.|Votre brouillon est conservé. Choisissez une autre case libre.|Dein Entwurf bleibt erhalten. Wähle eine andere freie Zelle.|O rascunho foi mantido. Escolha outra célula disponível.
入力を保持して別の空きセルを選ぶ|Keep draft and choose another cell|保留内容并选择其他空位|保留內容並選擇其他空位|입력을 유지하고 다른 빈 셀 선택|Conservar borrador y elegir otra casilla|Conserver le brouillon et choisir une autre case|Entwurf behalten und andere Zelle wählen|Manter rascunho e escolher outra célula
表示中に15秒経つと編集優先権を確認します|Editing priority is checked after 15 seconds on screen|显示15秒后确认编辑优先权|顯示15秒後確認編輯優先權|화면에 표시된 지 15초 후 편집 우선권을 확인합니다|La prioridad de edición se comprueba tras 15 segundos en pantalla|La priorité de modification est vérifiée après 15 secondes d’affichage|Die Bearbeitungspriorität wird nach 15 Sekunden Anzeige geprüft|A prioridade de edição é verificada após 15 segundos na tela
編集優先権の上限（5分）に達しました|The 5-minute editing limit has been reached|已达到5分钟编辑上限|已達到5分鐘編輯上限|편집 제한 시간 5분에 도달했습니다|Se alcanzó el límite de edición de 5 minutos|La limite de modification de 5 minutes est atteinte|Das Bearbeitungslimit von 5 Minuten ist erreicht|O limite de edição de 5 minutos foi atingido
このブラウザの別のフォームが編集中です|Another form in this browser is being edited|此浏览器中另一个表单正在编辑|此瀏覽器中另一個表單正在編輯|이 브라우저의 다른 양식에서 편집 중입니다|Se está editando otro formulario en este navegador|Un autre formulaire est en cours de modification dans ce navigateur|In diesem Browser wird ein anderes Formular bearbeitet|Outro formulário está sendo editado neste navegador
動画の添付|Video attachment|附加视频|附加影片|동영상 첨부|Adjuntar vídeo|Pièce jointe vidéo|Video anhängen|Anexar vídeo
動画（任意）|Video (optional)|视频（可选）|影片（選填）|동영상 (선택)|Vídeo (opcional)|Vidéo (facultatif)|Video (optional)|Vídeo (opcional)
動画を選択・差し替え|Select or replace video|选择或替换视频|選擇或替換影片|동영상 선택 또는 변경|Seleccionar o cambiar vídeo|Choisir ou remplacer la vidéo|Video auswählen oder ersetzen|Selecionar ou substituir vídeo
動画を選択|Choose video|选择视频|選擇影片|동영상 선택|Elegir vídeo|Choisir une vidéo|Video auswählen|Escolher vídeo
動画を変更|Change video|更换视频|更換影片|동영상 변경|Cambiar vídeo|Changer la vidéo|Video ändern|Alterar vídeo
動画を取り外す|Remove video|移除视频|移除影片|동영상 제거|Quitar vídeo|Retirer la vidéo|Video entfernen|Remover vídeo
動画情報を確認中…|Checking video…|正在检查视频…|正在檢查影片…|동영상 확인 중…|Comprobando vídeo…|Vérification de la vidéo…|Video wird geprüft…|Verificando vídeo…
タイトル（{count}文字まで・必須）|Title (required; up to {count} characters)|标题（必填，最多{count}字）|標題（必填，最多{count}字）|제목 (필수, 최대 {count}자)|Título (obligatorio; hasta {count} caracteres)|Titre (obligatoire ; {count} caractères max.)|Titel (erforderlich; max. {count} Zeichen)|Título (obrigatório; até {count} caracteres)
投稿者名（{count}文字まで・空欄なら名無し）|Author (up to {count} characters; blank for anonymous)|发布者名字（最多{count}字，留空则匿名）|發文者名字（最多{count}字，留空則匿名）|작성자 (최대 {count}자, 비우면 익명)|Autor (hasta {count} caracteres; vacío para anónimo)|Auteur ({count} caractères max. ; vide pour anonyme)|Verfasser (max. {count} Zeichen; leer für anonym)|Autor (até {count} caracteres; vazio para anônimo)
リンク（最大{count}個）|Links (up to {count})|链接（最多{count}个）|連結（最多{count}個）|링크 (최대 {count}개)|Enlaces (hasta {count})|Liens ({count} max.)|Links (max. {count})|Links (até {count})
リンクは最大{count}個までです|Use up to {count} links.|最多添加{count}个链接。|最多新增{count}個連結。|링크는 최대 {count}개까지입니다.|Usa hasta {count} enlaces.|Utilisez {count} liens maximum.|Verwende höchstens {count} Links.|Use até {count} links.
削除|Remove|删除|刪除|삭제|Eliminar|Supprimer|Entfernen|Remover
リンクURL（example.com も入力できます）|Link URL (example.com also accepted)|链接地址（也可输入example.com）|連結網址（也可輸入example.com）|링크 URL (example.com도 가능)|URL (también se admite example.com)|URL (example.com accepté aussi)|Link-URL (auch example.com möglich)|URL (example.com também é aceito)
＋リンクを追加|＋ Add link|＋ 添加链接|＋ 新增連結|＋ 링크 추가|＋ Añadir enlace|＋ Ajouter un lien|＋ Link hinzufügen|＋ Adicionar link
本文（{count}文字まで）|Description (up to {count} characters)|正文（最多{count}字）|內文（最多{count}字）|본문 (최대 {count}자)|Texto (hasta {count} caracteres)|Texte ({count} caractères max.)|Text (max. {count} Zeichen)|Texto (até {count} caracteres)
削除用パスワード（任意・12文字以上）|Deletion password (optional; 12+ characters)|删除密码（可选，至少12个字符）|刪除密碼（選填，至少12個字元）|삭제 비밀번호 (선택, 12자 이상)|Contraseña para eliminar (opcional; 12+ caracteres)|Mot de passe de suppression (facultatif ; 12 caractères min.)|Löschpasswort (optional; mindestens 12 Zeichen)|Senha de exclusão (opcional; 12+ caracteres)
設定した場合のみ、期限前に自分で削除できます。|Set a password to delete your post before it expires.|设置密码后，可在到期前自行删除。|設定密碼後，可在到期前自行刪除。|비밀번호를 설정하면 만료 전에 직접 삭제할 수 있습니다.|Establece una contraseña para eliminar la publicación antes de que caduque.|Définissez un mot de passe pour supprimer votre publication avant son expiration.|Mit einem Passwort kannst du deinen Beitrag vor Ablauf löschen.|Defina uma senha para excluir sua publicação antes do vencimento.
画像（最大{count}枚）|Images (up to {count})|图片（最多{count}张）|圖片（最多{count}張）|이미지 (최대 {count}장)|Imágenes (hasta {count})|Images ({count} max.)|Bilder (max. {count})|Imagens (até {count})
{count}枚目|Image {count}|第{count}张|第{count}張|이미지 {count}|Imagen {count}|Image {count}|Bild {count}|Imagem {count}
（セル表示用）|(board image)|（看板显示用）|（看板顯示用）|(보드 표시용)|(imagen del tablero)|(image du tableau)|(für das Spielfeld)|(imagem do painel)
画像を変更|Change image|更换图片|更換圖片|이미지 변경|Cambiar imagen|Changer l’image|Bild ändern|Alterar imagem
{count}枚目を選択|Choose image {count}|选择第{count}张图片|選擇第{count}張圖片|이미지 {count} 선택|Elegir imagen {count}|Choisir l’image {count}|Bild {count} auswählen|Escolher imagem {count}
選択中：|Selected: |已选择：|已選擇：|선택됨: |Seleccionado: |Sélection : |Ausgewählt: |Selecionado: 
1枚目をセル表示用にトリミングしてください|Crop the first image for the board|请裁剪第一张图片以用于看板|請裁切第一張圖片以用於看板|첫 이미지를 보드 표시용으로 자르세요|Recorta la primera imagen para el tablero|Recadrez la première image pour le tableau|Schneide das erste Bild für das Spielfeld zu|Recorte a primeira imagem para o painel
保存|Save|保存|儲存|저장|Guardar|Enregistrer|Speichern|Salvar
保存中...|Saving…|正在保存…|正在儲存…|저장 중…|Guardando…|Enregistrement…|Wird gespeichert…|Salvando…
決済ページを準備中...|Preparing checkout…|正在准备付款页面…|正在準備付款頁面…|결제 페이지 준비 중…|Preparando el pago…|Préparation du paiement…|Zahlung wird vorbereitet…|Preparando pagamento…
決済へ進む|Proceed to checkout|前往付款|前往付款|결제 진행|Ir al pago|Passer au paiement|Weiter zur Zahlung|Ir para pagamento
動画を再生|Play video|播放视频|播放影片|동영상 재생|Reproducir vídeo|Lire la vidéo|Video abspielen|Reproduzir vídeo
投稿動画|Post video|帖子视频|貼文影片|게시물 동영상|Vídeo de la publicación|Vidéo de la publication|Beitragsvideo|Vídeo da publicação
動画の先頭フレーム|First video frame|视频首帧|影片首幀|동영상 첫 프레임|Primer fotograma|Première image de la vidéo|Erstes Videobild|Primeiro quadro do vídeo
動画の操作バー|Video controls|视频控制栏|影片控制列|동영상 컨트롤|Controles de vídeo|Commandes vidéo|Videosteuerung|Controles de vídeo
操作バーから動画を再生|Play video from controls|从控制栏播放视频|從控制列播放影片|컨트롤에서 동영상 재생|Reproducir desde los controles|Lire depuis les commandes|Video über die Steuerung abspielen|Reproduzir pelos controles
再生時間は準備後に表示|Duration appears when ready|准备完成后显示时长|準備完成後顯示時長|준비 후 재생 시간 표시|La duración aparece al estar listo|La durée s’affiche une fois prête|Dauer wird nach dem Laden angezeigt|A duração aparece quando estiver pronto
再生位置（準備中）|Playback position (loading)|播放位置（准备中）|播放位置（準備中）|재생 위치 (준비 중)|Posición (cargando)|Position (chargement)|Wiedergabeposition (wird geladen)|Posição (carregando)
音量（準備中）|Volume (loading)|音量（准备中）|音量（準備中）|음량 (준비 중)|Volumen (cargando)|Volume (chargement)|Lautstärke (wird geladen)|Volume (carregando)
全画面（準備中）|Fullscreen (loading)|全屏（准备中）|全螢幕（準備中）|전체 화면 (준비 중)|Pantalla completa (cargando)|Plein écran (chargement)|Vollbild (wird geladen)|Tela cheia (carregando)
期限なし|No expiry|无期限|無期限|기한 없음|Sin vencimiento|Sans expiration|Unbegrenzt|Sem vencimento
期限切れ|Expired|已到期|已到期|만료됨|Caducado|Expiré|Abgelaufen|Expirado
残り{count}分|{count} minutes left|剩余{count}分钟|剩餘{count}分鐘|{count}분 남음|Quedan {count} minutos|Il reste {count} minutes|Noch {count} Minuten|Restam {count} minutos
残り {time}|Time left: {time}|剩余时间：{time}|剩餘時間：{time}|남은 시간: {time}|Tiempo restante: {time}|Temps restant : {time}|Verbleibend: {time}|Tempo restante: {time}
{days}日 {hours}時間 {minutes}分 {seconds}秒|{days}d {hours}h {minutes}m {seconds}s|{days}天 {hours}小时 {minutes}分 {seconds}秒|{days}天 {hours}小時 {minutes}分 {seconds}秒|{days}일 {hours}시간 {minutes}분 {seconds}초|{days}d {hours}h {minutes}min {seconds}s|{days}j {hours}h {minutes}min {seconds}s|{days}T {hours}h {minutes}min {seconds}s|{days}d {hours}h {minutes}min {seconds}s
{name}さんが（{x}.{y}）のセルを埋めました！|{name} posted in cell ({x}.{y})!|{name}在格子（{x}.{y}）发布了帖子！|{name}在格子（{x}.{y}）發布了貼文！|{name}님이 ({x}.{y}) 셀에 게시했습니다!|¡{name} publicó en ({x}.{y})!|{name} a publié dans la case ({x}.{y}) !|{name} hat in Zelle ({x}.{y}) gepostet!|{name} publicou na célula ({x}.{y})!
本当に（{x},{y}）のセルを削除しますか？|Delete the post in cell ({x},{y})?|确定删除格子（{x},{y}）的帖子吗？|確定刪除格子（{x},{y}）的貼文嗎？|({x},{y}) 셀의 게시물을 삭제할까요?|¿Eliminar la publicación de ({x},{y})?|Supprimer la publication de la case ({x},{y}) ?|Beitrag in Zelle ({x},{y}) wirklich löschen?|Excluir a publicação da célula ({x},{y})?
管理者パスワードを入力してください|Enter the administrator password|请输入管理员密码|請輸入管理員密碼|관리자 비밀번호를 입력하세요|Introduce la contraseña de administrador|Saisissez le mot de passe administrateur|Administratorpasswort eingeben|Digite a senha de administrador
削除用パスワードを入力してください|Enter the deletion password|请输入删除密码|請輸入刪除密碼|삭제 비밀번호를 입력하세요|Introduce la contraseña de eliminación|Saisissez le mot de passe de suppression|Löschpasswort eingeben|Digite a senha de exclusão
セルを削除しました|Post deleted|帖子已删除|貼文已刪除|게시물이 삭제되었습니다|Publicación eliminada|Publication supprimée|Beitrag gelöscht|Publicação excluída
タイトルを入力してください|Enter a title|请输入标题|請輸入標題|제목을 입력하세요|Introduce un título|Saisissez un titre|Titel eingeben|Digite um título
本文を入力してください|Enter the text|请输入正文|請輸入內文|본문을 입력하세요|Introduce el texto|Saisissez le texte|Text eingeben|Digite o texto
画像を選択してください|Choose an image|请选择图片|請選擇圖片|이미지를 선택하세요|Elige una imagen|Choisissez une image|Bild auswählen|Escolha uma imagem
画像は最大{count}枚までです|Choose up to {count} images|最多选择{count}张图片|最多選擇{count}張圖片|이미지는 최대 {count}장까지 선택하세요|Elige hasta {count} imágenes|Choisissez {count} images maximum|Wähle höchstens {count} Bilder|Escolha até {count} imagens
決済を再開・確認|Resume / check payment|继续或检查付款|繼續或檢查付款|결제 재개·확인|Reanudar / comprobar pago|Reprendre / vérifier le paiement|Zahlung fortsetzen / prüfen|Retomar / verificar pagamento
キャンセルして解除|Cancel and release|取消并释放|取消並釋放|취소하고 해제|Cancelar y liberar|Annuler et libérer|Abbrechen und freigeben|Cancelar e liberar
決済手続き中のセルがあります。再試行では同じ注文を再開します。|A checkout is pending. Retrying resumes the same order.|有正在付款的格子。重试将继续同一订单。|有正在付款的格子。重試將繼續同一訂單。|진행 중인 결제가 있습니다. 재시도하면 같은 주문이 재개됩니다.|Hay un pago pendiente. Reintentar reanuda el mismo pedido.|Un paiement est en attente. Réessayer reprend la même commande.|Eine Zahlung ist offen. Ein neuer Versuch setzt dieselbe Bestellung fort.|Há um pagamento pendente. Tentar novamente retoma o mesmo pedido.
通信結果を確認中です。確認できない間は期限まで確保します。|Checking the result. The cell stays reserved until its hold expires.|正在确认结果。确认前将保留至预留到期。|正在確認結果。確認前將保留至預留到期。|결과를 확인 중입니다. 확인될 때까지 예약 기한 내 셀을 유지합니다.|Comprobando el resultado. La casilla se conserva hasta que venza la reserva.|Vérification du résultat. La case reste réservée jusqu’à l’expiration.|Ergebnis wird geprüft. Die Zelle bleibt bis zum Reservierungsende gesperrt.|Verificando o resultado. A célula fica reservada até o vencimento.
決済がキャンセルされました。投稿はまだ完了していません。|Payment cancelled. Your post is not published yet.|付款已取消，帖子尚未发布。|付款已取消，貼文尚未發布。|결제가 취소되었습니다. 아직 게시되지 않았습니다.|Pago cancelado. La publicación aún no se ha publicado.|Paiement annulé. Votre publication n’est pas encore publiée.|Zahlung abgebrochen. Der Beitrag wurde noch nicht veröffentlicht.|Pagamento cancelado. A publicação ainda não foi publicada.
決済が完了し、投稿が反映されました。|Payment complete. Your post is published.|付款完成，帖子已发布。|付款完成，貼文已發布。|결제가 완료되어 게시되었습니다.|Pago completado. Publicación publicada.|Paiement effectué. Votre publication est en ligne.|Zahlung abgeschlossen. Dein Beitrag ist veröffentlicht.|Pagamento concluído. Sua publicação está no ar.
決済中にそのセルが埋まったため、投稿は反映されませんでした。決済は自動返金されています。|The cell became unavailable during payment. Your post was not published and the payment was refunded.|付款时该格子已被占用。帖子未发布，款项已自动退还。|付款時該格子已被占用。貼文未發布，款項已自動退還。|결제 중 셀이 사용되었습니다. 게시되지 않았으며 자동 환불되었습니다.|La casilla se ocupó durante el pago. No se publicó y el pago fue reembolsado.|La case a été occupée pendant le paiement. La publication n’a pas été créée et le paiement a été remboursé.|Die Zelle wurde während der Zahlung belegt. Der Beitrag wurde nicht veröffentlicht und die Zahlung erstattet.|A célula foi ocupada durante o pagamento. A publicação não foi criada e o pagamento foi reembolsado.
決済中にそのセルが埋まりましたが、自動返金に失敗しました。管理者確認が必要です。|The cell became unavailable and the automatic refund failed. Contact the administrator.|格子已被占用且自动退款失败，请联系管理员。|格子已被占用且自動退款失敗，請聯絡管理員。|셀이 사용되었고 자동 환불에 실패했습니다. 관리자에게 문의하세요.|La casilla se ocupó y falló el reembolso automático. Contacta al administrador.|La case a été occupée et le remboursement automatique a échoué. Contactez l’administrateur.|Die Zelle ist belegt und die automatische Erstattung ist fehlgeschlagen. Kontaktiere den Administrator.|A célula foi ocupada e o reembolso automático falhou. Contate o administrador.
決済は完了しました。セル反映に少し時間がかかっている可能性があります。ページを更新して確認してください。|Payment completed. Publishing may take a moment; refresh to check.|付款完成，发布可能稍有延迟。请刷新确认。|付款完成，發布可能稍有延遲。請重新整理確認。|결제가 완료되었습니다. 게시에 잠시 걸릴 수 있으니 새로고침해 확인하세요.|Pago completado. Publicar puede tardar un momento; actualiza para comprobarlo.|Paiement effectué. La publication peut prendre un instant ; actualisez pour vérifier.|Zahlung abgeschlossen. Die Veröffentlichung kann etwas dauern; bitte aktualisieren.|Pagamento concluído. A publicação pode demorar um pouco; atualize para verificar.
メンテナンス中です。しばらくしてから再試行してください。|Maintenance in progress. Please try again later.|正在维护，请稍后重试。|維護中，請稍後再試。|점검 중입니다. 잠시 후 다시 시도하세요.|En mantenimiento. Inténtalo más tarde.|Maintenance en cours. Réessayez plus tard.|Wartungsarbeiten. Bitte später erneut versuchen.|Em manutenção. Tente novamente mais tarde.
操作を完了できません。接続を確認して再度お試しください。|Unable to complete the action. Check your connection and try again.|无法完成操作，请检查网络后重试。|無法完成操作，請檢查網路後再試。|작업을 완료하지 못했습니다. 연결을 확인하고 다시 시도하세요.|No se pudo completar la acción. Comprueba la conexión e inténtalo de nuevo.|Impossible de terminer l’action. Vérifiez votre connexion et réessayez.|Aktion nicht abgeschlossen. Prüfe die Verbindung und versuche es erneut.|Não foi possível concluir a ação. Verifique a conexão e tente novamente.
入力内容を確認してください。|Check the information you entered.|请检查输入内容。|請檢查輸入內容。|입력 내용을 확인하세요.|Comprueba los datos introducidos.|Vérifiez les informations saisies.|Prüfe deine Eingaben.|Verifique os dados informados.
現在この操作を受け付けられません。時間をおいて再度お試しください。|This action is temporarily unavailable. Try again later.|此操作暂时不可用，请稍后重试。|此操作暫時無法使用，請稍後再試。|현재 이 작업을 사용할 수 없습니다. 잠시 후 다시 시도하세요.|Esta acción no está disponible temporalmente. Inténtalo más tarde.|Cette action est temporairement indisponible. Réessayez plus tard.|Diese Aktion ist vorübergehend nicht verfügbar. Bitte später erneut versuchen.|Esta ação está temporariamente indisponível. Tente novamente mais tarde.
パスワードが正しくありません。|Incorrect password.|密码不正确。|密碼不正確。|비밀번호가 올바르지 않습니다.|Contraseña incorrecta.|Mot de passe incorrect.|Falsches Passwort.|Senha incorreta.
コメントは最大100件までです|Up to 100 comments are allowed.|最多允许100条评论。|最多允許100則留言。|댓글은 최대 100개까지 가능합니다.|Se permiten hasta 100 comentarios.|100 commentaires maximum.|Höchstens 100 Kommentare sind möglich.|São permitidos até 100 comentários.
連続投稿はできません。30秒以上あけて再度投稿してください。|Wait at least 30 seconds before posting another comment.|请至少等待30秒后再评论。|請至少等待30秒後再留言。|다음 댓글은 30초 이상 기다린 후 게시하세요.|Espera al menos 30 segundos antes de volver a comentar.|Attendez au moins 30 secondes avant de commenter à nouveau.|Warte mindestens 30 Sekunden vor dem nächsten Kommentar.|Aguarde pelo menos 30 segundos antes de comentar novamente.
無料通常1日セルは1人1日3回までです|Free 1-day posts are limited to 3 per person per day.|免费1天帖子每人每天最多3次。|免費1天貼文每人每天最多3次。|무료 1일 게시물은 1인 1일 3회까지입니다.|Las publicaciones gratuitas de 1 día se limitan a 3 por persona al día.|Les publications gratuites d’un jour sont limitées à 3 par personne et par jour.|Kostenlose 1-Tages-Beiträge sind auf 3 pro Person und Tag begrenzt.|Publicações grátis de 1 dia são limitadas a 3 por pessoa por dia.
このセルは投稿済み、または決済手続き中です。|This cell is occupied or in checkout. Choose another available cell.|该格子已发布或正在付款，请选择其他空位。|該格子已有貼文或正在付款，請選擇其他空位。|이미 게시되었거나 결제 중인 셀입니다. 다른 빈 셀을 선택하세요.|La casilla está ocupada o en pago. Elige otra libre.|Cette case est occupée ou en cours de paiement. Choisissez-en une autre.|Diese Zelle ist belegt oder wird bezahlt. Wähle eine andere freie Zelle.|Esta célula está ocupada ou em pagamento. Escolha outra disponível.
リンクURLは example.com または https://example.com の形式で入力してください。http・https以外の方式や制御文字は使えません。|Enter a link such as example.com or https://example.com. Only HTTP and HTTPS are allowed.|请输入example.com或https://example.com等链接，仅支持HTTP和HTTPS。|請輸入example.com或https://example.com等連結，僅支援HTTP和HTTPS。|example.com 또는 https://example.com 형식으로 입력하세요. HTTP와 HTTPS만 지원합니다.|Introduce un enlace como example.com o https://example.com. Solo HTTP y HTTPS.|Saisissez un lien comme example.com ou https://example.com. HTTP et HTTPS uniquement.|Gib einen Link wie example.com oder https://example.com ein. Nur HTTP und HTTPS sind erlaubt.|Digite um link como example.com ou https://example.com. Apenas HTTP e HTTPS.
MP4（H.264・AACまたは音声なし）、20MB以下・60秒以内・1本。盤面には添付画像1枚目を表示します。|One MP4 (H.264, AAC or no audio), up to 20MB and 60 seconds. The board shows the first attached image.|仅限1个MP4（H.264、AAC或无音轨），不超过20MB和60秒。看板显示第一张附图。|限1個MP4（H.264、AAC或無音軌），不超過20MB及60秒。看板顯示第一張附圖。|MP4 1개 (H.264, AAC 또는 무음), 20MB·60초 이하. 보드에는 첫 첨부 이미지가 표시됩니다.|Un MP4 (H.264, AAC o sin audio), hasta 20MB y 60 segundos. El tablero muestra la primera imagen adjunta.|Un MP4 (H.264, AAC ou sans son), 20 Mo et 60 secondes max. Le tableau affiche la première image jointe.|Ein MP4 (H.264, AAC oder ohne Ton), maximal 20 MB und 60 Sekunden. Das Spielfeld zeigt das erste angehängte Bild.|Um MP4 (H.264, AAC ou sem áudio), até 20MB e 60 segundos. O painel mostra a primeira imagem anexada.
このMP4はそのまま投稿できません。H.264・AACまたは音声なし、20MB以下・60秒以内のMP4を選んでください。|Choose a standard MP4 with H.264 video, AAC or no audio, up to 20MB and 60 seconds.|请选择标准MP4：H.264视频、AAC或无音轨，不超过20MB和60秒。|請選擇標準MP4：H.264影片、AAC或無音軌，不超過20MB及60秒。|일반 MP4 (H.264, AAC 또는 무음), 20MB·60초 이하를 선택하세요.|Elige un MP4 estándar con H.264, AAC o sin audio, hasta 20MB y 60 segundos.|Choisissez un MP4 standard H.264, AAC ou sans son, 20 Mo et 60 secondes max.|Wähle ein Standard-MP4 mit H.264, AAC oder ohne Ton, maximal 20 MB und 60 Sekunden.|Escolha um MP4 padrão com H.264, AAC ou sem áudio, até 20MB e 60 segundos.
動画はプレミアム投稿限定です。|Videos are available for premium posts only.|仅高级帖子可附加视频。|僅進階貼文可附加影片。|동영상은 프리미엄 게시물에서만 가능합니다.|Los vídeos son exclusivos de publicaciones prémium.|Les vidéos sont réservées aux publications premium.|Videos sind nur für Premium-Beiträge verfügbar.|Vídeos estão disponíveis apenas para publicações premium.
画像は8MB以下にしてください|Choose a JPEG, PNG or WebP image up to 8MB.|请选择不超过8MB的JPEG、PNG或WebP图片。|請選擇不超過8MB的JPEG、PNG或WebP圖片。|8MB 이하의 JPEG, PNG 또는 WebP 이미지를 선택하세요.|Elige una imagen JPEG, PNG o WebP de hasta 8MB.|Choisissez une image JPEG, PNG ou WebP de 8 Mo maximum.|Wähle ein JPEG-, PNG- oder WebP-Bild bis 8 MB.|Escolha uma imagem JPEG, PNG ou WebP de até 8MB.
動画を送信中…|Uploading video…|正在上传视频…|正在上傳影片…|동영상 업로드 중…|Subiendo vídeo…|Envoi de la vidéo…|Video wird hochgeladen…|Enviando vídeo…
先頭フレームの画像を生成・保存中…|Creating and saving the first frame…|正在生成并保存首帧…|正在產生並儲存首幀…|첫 프레임 생성·저장 중…|Creando y guardando el primer fotograma…|Création et enregistrement de la première image…|Erstes Videobild wird erstellt und gespeichert…|Criando e salvando o primeiro quadro…
動画とサムネイルの準備ができました。|Video and thumbnail are ready.|视频和缩略图已准备就绪。|影片及縮圖已準備完成。|동영상과 미리보기가 준비되었습니다.|Vídeo y miniatura listos.|Vidéo et miniature prêtes.|Video und Vorschaubild sind bereit.|Vídeo e miniatura prontos.
プレーヤーの再生ボタンを押してください。|Press the play button on the player.|请按播放器的播放按钮。|請按播放器的播放按鈕。|플레이어의 재생 버튼을 누르세요.|Pulsa el botón de reproducción del reproductor.|Appuyez sur le bouton de lecture du lecteur.|Drücke die Wiedergabetaste im Player.|Pressione o botão de reprodução do player.
原文を表示|Show original|显示原文|顯示原文|원문 보기|Ver original|Afficher l’original|Original anzeigen|Mostrar original
翻訳を表示|Show translation|显示翻译|顯示翻譯|번역 보기|Ver traducción|Afficher la traduction|Übersetzung anzeigen|Mostrar tradução
翻訳を再試行|Retry translation|重试翻译|重試翻譯|번역 다시 시도|Reintentar traducción|Réessayer la traduction|Übersetzung erneut versuchen|Tentar traduzir novamente
自動翻訳しています…|Translating…|正在自动翻译…|正在自動翻譯…|자동 번역 중…|Traduciendo…|Traduction…|Wird übersetzt…|Traduzindo…
自動翻訳|Automatic translation|自动翻译|自動翻譯|자동 번역|Traducción automática|Traduction automatique|Automatische Übersetzung|Tradução automática
投稿の自動翻訳は準備中です。原文を表示しています。|Post translation is not configured yet. Showing the original.|帖子翻译尚未设置，当前显示原文。|貼文翻譯尚未設定，目前顯示原文。|게시물 번역이 아직 설정되지 않아 원문을 표시합니다.|La traducción aún no está configurada. Se muestra el original.|La traduction n’est pas encore configurée. Le texte original est affiché.|Die Beitragsübersetzung ist noch nicht eingerichtet. Das Original wird angezeigt.|A tradução ainda não foi configurada. Exibindo o original.
翻訳できませんでした。原文を表示しています。|Translation unavailable. Showing the original.|暂时无法翻译，正在显示原文。|暫時無法翻譯，目前顯示原文。|번역할 수 없어 원문을 표시합니다.|Traducción no disponible. Se muestra el original.|Traduction indisponible. Le texte original est affiché.|Übersetzung nicht verfügbar. Das Original wird angezeigt.|Tradução indisponível. Exibindo o original.
翻訳は公開済みの文章だけが対象です。|Only published text is translated.|仅翻译已公开的文字。|僅翻譯已公開的文字。|공개된 글만 번역합니다.|Solo se traduce el texto publicado.|Seul le texte publié est traduit.|Nur veröffentlichte Texte werden übersetzt.|Apenas textos publicados são traduzidos.
ページが見つかりません。|Page not found.|找不到页面。|找不到頁面。|페이지를 찾을 수 없습니다.|Página no encontrada.|Page introuvable.|Seite nicht gefunden.|Página não encontrada.
盤面に戻る|Back to the board|返回看板|返回看板|보드로 돌아가기|Volver al tablero|Retour au tableau|Zurück zum Spielfeld|Voltar ao painel
`.trim().split("\n").map(line => line.split("|"));
const extras = new Map(extraCatalogRows.map(row=>[row[0],row.slice(1)]));
export const catalogRows = [...baseRows.map(row=>{
 const extra=extras.get(row[0]);
 if(!extra||extra.length!==9)throw new Error(`Missing interface translations: ${row[0]}`);
 return [...row,...extra];
}),...navigationCatalogRows,...uploadCatalogRows,...postTextCatalogRows,...siteInformationCatalogRows,...campaignCatalogRows];
