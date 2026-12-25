/* Transport component only. Model the four native callback lengths with
 * synthetic bytes, then use nginx's real queue, serializer, splitter, revert
 * and loss code. No sockets or TLS state. Reuse the FIN gate's fixtures. */
#define main historical_fin_main
#include "verify-quic-fin.c"
#undef main

#define HS NGX_QUIC_ENCRYPTION_HANDSHAKE
static unsigned char sample[8192];

static ngx_quic_send_ctx_t *
begin(struct fixture *f, unsigned level)
{
    ngx_quic_send_ctx_t *ctx;
    initialize(f, 0, 0);
    f->qc.push.data = &f->parent;
    ctx = ngx_quic_get_send_ctx(&f->qc, level);
    ctx->level = level;
    return ctx;
}

static ngx_quic_frame_t *
part(struct fixture *f, ngx_quic_send_ctx_t *ctx, size_t n)
{
    ngx_quic_frame_t *x = ngx_quic_alloc_frame(&f->parent);
    CHECK(x && ctx->crypto_sent + n <= sizeof(sample));
    x->type = NGX_QUIC_FT_CRYPTO;
    x->level = ctx->level;
    x->u.crypto.offset = ctx->crypto_sent;
    x->u.crypto.length = n;
    x->data = ngx_quic_copy_buffer(&f->parent, sample + ctx->crypto_sent, n);
    CHECK(x->data && x->data != NGX_CHAIN_ERROR);
    ctx->crypto_sent += n;
    return x;
}

static void
finish(struct fixture *f, ngx_quic_send_ctx_t *ctx)
{
    ngx_quic_free_frames(&f->parent, &ctx->frames);
    CHECK(queued(&f->qc.free_frames) == f->qc.nframes);
    CHECK(ngx_queue_empty(&ctx->sending) && ngx_queue_empty(&ctx->sent));
    unpost(&f->qc.push);
    while (nalloc) { free(allocations[--nalloc]); }
}

static size_t
verify_bytes(ngx_quic_frame_t *x, size_t offset)
{
    unsigned char bytes[8192];
    const unsigned char *p = bytes, *end;
    uint64_t off, n;
    ssize_t length = ngx_quic_create_frame(bytes, x);
    CHECK(length == x->len && length > 0 && x->need_ack);
    end = bytes + length;
    CHECK(*p++ == NGX_QUIC_FT_CRYPTO && read_int(&p, end, &off)
          && read_int(&p, end, &n) && off == offset);
    CHECK(n == (size_t) (end - p) && n == x->u.crypto.length);
    CHECK(!memcmp(p, sample + offset, n));
    return (size_t) (p - bytes);
}

static size_t
flight(size_t signature, size_t budget, int reverse, int joined)
{
    struct fixture f;
    const size_t lengths[] = {110, 1474, signature, 36};
    ngx_buf_t *buffers[4];
    ngx_quic_send_ctx_t *ctx = begin(&f, HS);
    ngx_quic_frame_t *x;
    ngx_queue_t *q;
    size_t i, bytes = 0, headers = 0, room = budget;

    for (i = 0; i < 4; i++) {
        x = part(&f, ctx, lengths[i]);
        buffers[i] = x->data->buf;
        CHECK(buffers[i]->num == 1);
        unpost(&f.qc.push);
        fail_allocation = 1;
        ngx_quic_queue_frame(&f.qc, x);
        fail_allocation = 0;
        CHECK(f.qc.push.posted && queued(&ctx->frames) == (joined ? 1 : i + 1));
        if (joined && i) { CHECK(x->data == NULL); }
    }
    CHECK(f.qc.nframes == (joined ? 2u : 4u));
    for (q = ngx_queue_head(&ctx->frames); q != ngx_queue_sentinel(&ctx->frames);
         q = ngx_queue_next(q))
    {
        x = ngx_queue_data(q, ngx_quic_frame_t, queue);
        if ((size_t) x->len > room) {
            CHECK(ngx_quic_split_frame(&f.parent, x, room) == NGX_OK);
        }
        headers += verify_bytes(x, bytes);
        bytes += x->u.crypto.length;
        room -= x->len;
        if (room < 6) { room = 1200; }
    }
    CHECK(bytes == ctx->crypto_sent);
    while (!ngx_queue_empty(&ctx->frames)) {
        q = reverse ? ngx_queue_last(&ctx->frames) : ngx_queue_head(&ctx->frames);
        x = ngx_queue_data(q, ngx_quic_frame_t, queue);
        ngx_queue_remove(q);
        ngx_quic_free_frame(&f.parent, x);
    }
    for (i = 0; i < 4; i++) { CHECK(buffers[i]->num == 0); }
    finish(&f, ctx);
    return headers;
}

static void
history(unsigned lost)
{
    struct fixture f;
    uint64_t counters[NGX_QUIC_SEND_CTX_LAST] = {0};
    ngx_quic_send_ctx_t *ctx = begin(&f, HS);
    ngx_quic_frame_t *x = part(&f, ctx, 110);
    ngx_quic_queue_frame(&f.qc, x);
    ngx_quic_queue_frame(&f.qc, part(&f, ctx, 1474));
    CHECK(queued(&ctx->frames) == 1);
    x->pkt_need_ack = 1;  /* output marks it before moving the queue link */
    ngx_queue_remove(&x->queue);
    if (lost) {
        ngx_queue_insert_tail(&ctx->sent, &x->queue);
        ngx_quic_resend_frames(&f.parent, ctx);
    } else {
        ngx_queue_insert_tail(&ctx->sending, &x->queue);
        ctx->pnum = 1;
        ngx_quic_revert_send(&f.parent, counters);
        CHECK(!ctx->pnum);
    }
    CHECK(ngx_queue_head(&ctx->frames) == &x->queue && x->pkt_need_ack);
    ngx_quic_queue_frame(&f.qc, part(&f, ctx, 79));
    CHECK(queued(&ctx->frames) == 2 && x->u.crypto.length == 1584);
    CHECK(verify_bytes(x, 0) == 4);
    finish(&f, ctx);
}

static void
guards(unsigned mode)
{
    struct fixture f;
    ngx_quic_send_ctx_t *ctx = begin(&f, mode == 0 ? NGX_QUIC_ENCRYPTION_INITIAL
        : mode == 1 ? NGX_QUIC_ENCRYPTION_APPLICATION : HS);
    ngx_quic_frame_t *x = part(&f, ctx, 110), *y;
    ngx_buf_t *b = x->data->buf, saved = *b;
    ngx_quic_queue_frame(&f.qc, x);
    y = part(&f, ctx, mode == 2 ? 3987 : mode == 3 ? 3986 : 36);
    switch (mode) {
    case 4: y->u.crypto.offset++; break;
    case 5: y->pkt_need_ack = 1; break;
    case 6: x->level = NGX_QUIC_ENCRYPTION_INITIAL; break;
    case 7: x->u.crypto.offset = 1; break;
    case 8: y->len = 12; break;
    case 9: b->num++; break;
    case 10: b->last--; break;
    case 11: b->sync = 1; break;
    case 12: b->tag = NULL; break;
    case 13: ctx->crypto_sent = MAX62; break;
    case 14: f.qc.closing = 1; break;
    case 15: x->type = NGX_QUIC_FT_PING; break;
    case 16: y->u.crypto.length--; break;
    case 17: y->data->buf->last--; break;
    case 18: y->u.crypto.offset--; break;
    case 19:
        ngx_quic_queue_frame(&f.qc, y);
        ngx_quic_queue_frame(&f.qc, part(&f, ctx, 4));
        ngx_quic_queue_frame(&f.qc, part(&f, ctx, 5));
        y = part(&f, ctx, 6);
        break;
    }
    ngx_quic_queue_frame(&f.qc, y);
    CHECK(queued(&ctx->frames) == (mode == 3 ? 1 : 2));
    if (mode == 3) { CHECK(verify_bytes(x, 0) == 4 && x->u.crypto.length == 4096); }
    *b = saved;
    finish(&f, ctx);
}

int main(int argc, char **argv)
{
    size_t i, budget, signature;
    int reverse;
    int joined = !(argc > 1 && !strcmp(argv[1], "--baseline"));
    for (i = 0; i < sizeof(sample); i++) { sample[i] = (unsigned char) (i * 29 + i / 11); }
    for (signature = 79; signature <= 80; signature++) {
        for (reverse = 0; reverse < 2; reverse++) {
            CHECK(flight(signature, 1070, reverse, joined) == (joined ? 9 : 23));
            if (joined) {
                for (budget = 6; budget <= 1200; budget++) {
                    flight(signature, budget, reverse, 1);
                }
            }
        }
    }
    if (joined) {
        history(0); history(1);
        for (i = 0; i < 20; i++) { guards((unsigned) i); }
    }
    printf("Handshake headers: %d B. Split/release matrix: %d. Guards: %d. Revert/loss: %d.\n",
           joined ? 9 : 23, joined ? 4780 : 0, joined ? 20 : 0, joined ? 2 : 0);
    return 0;
}
