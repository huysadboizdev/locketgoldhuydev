"""Authenticated customer and audited admin referral APIs."""
from flask import Blueprint, g, jsonify, request

from . import referrals
from .admin_api import admin_token_required, _parse_pagination
from .token_auth import access_required
from .user_auth import validate_csrf

bp = Blueprint('referrals',__name__)


@bp.after_request
def private(response):
    response.headers['Cache-Control']='private, no-store, must-revalidate'
    response.headers['Pragma']='no-cache'
    return response


@bp.errorhandler(referrals.ReferralError)
def referral_error(error):
    return jsonify(success=False,error=error.code,msg=error.message),error.status


@bp.route('/api/referrals/me')
@access_required
def me():
    return jsonify(success=True,referral=referrals.dashboard(g.current_user['id']))


@bp.route('/api/referrals/<kind>',methods=['GET'])
@access_required
def history(kind):
    if kind not in ('invitees','ledger','redemptions','cycles'):
        return jsonify(success=False,error='not_found',msg='Not found'),404
    limit,offset=_parse_pagination(20)
    return jsonify(success=True,**referrals.history(g.current_user['id'],kind,limit,offset))


@bp.route('/api/referrals/redemptions',methods=['POST'])
@access_required
def redeem():
    if not validate_csrf():
        return jsonify(success=False,error='invalid_csrf_token',msg='CSRF token is invalid'),403
    body=request.get_json(silent=True)
    if not isinstance(body,dict):
        raise referrals.ReferralError('invalid_payload')
    return jsonify(success=True,redemption=referrals.redeem(g.current_user['id'],body.get('recipient'),body.get('idempotency_key'),months=body.get('months',1),plan_code=body.get('plan_code')))


@bp.route('/admin/api/referrals/config',methods=['GET','PUT'])
@bp.route('/api/admin/referrals/config',methods=['GET','PUT'])
@admin_token_required
def config():
    current=referrals.configure(request.get_json(silent=True),g.current_user['id']) if request.method=='PUT' else referrals.config()
    return jsonify(success=True,config=current,products=referrals.reward_products(),plans=[{'id':p['id'],'name':p['name']} for p in referrals.eligible_plans()])


@bp.route('/admin/api/referrals/redemptions')
@bp.route('/api/admin/referrals/redemptions')
@admin_token_required
def redemptions():
    limit,offset=_parse_pagination(20)
    return jsonify(success=True,**referrals.admin_redemptions(request.args.get('status'),request.args.get('q','')[:100],limit,offset))


@bp.route('/admin/api/referrals/redemptions/<int:redemption_id>/<action>',methods=['POST'])
@bp.route('/api/admin/referrals/redemptions/<int:redemption_id>/<action>',methods=['POST'])
@admin_token_required
def transition(redemption_id,action):
    body=request.get_json(silent=True)
    if not isinstance(body,dict):
        raise referrals.ReferralError('invalid_payload')
    return jsonify(success=True,redemption=referrals.transition(redemption_id,action,body.get('note',''),g.current_user['id']))


@bp.route('/admin/api/referrals/users')
@bp.route('/api/admin/referrals/users')
@admin_token_required
def users():
    limit,offset=_parse_pagination(20)
    return jsonify(success=True,**referrals.admin_users(request.args.get('q','')[:100],limit,offset))
