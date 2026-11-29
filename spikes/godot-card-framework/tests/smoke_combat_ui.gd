extends SceneTree

const Client = preload("res://client.gd")
const CardFace = preload("res://card_face.gd")

class CombatFixture extends Client:
	var actions: Array[Array] = []

	func _ready() -> void:
		_mount_battle()

	func _input_action(kind: String, index: int = -1, target: int = -1) -> void:
		if kind in INSPECTION_TITLES:
			super._input_action(kind, index, target)
		else:
			actions.append([kind, index, target])


var failures := PackedStringArray()


func _initialize() -> void:
	_exercise.call_deferred()


func _exercise() -> void:
	var battle := CombatFixture.new()
	battle.size = Vector2(1180, 770)
	root.add_child(battle)
	await process_frame
	var game := _snapshot(["strike", "strike", "guard"], ["brace"], 2)
	battle._apply_model(game)
	await process_frame
	var cards := battle.hand.cards_node.get_children()
	_check(cards.size() == 3 and cards[0] != cards[1], "Duplicate cards retain independent hand nodes")
	var attack := _face(cards[1])
	var energy: Label = battle.labels.energy
	_check(attack.cost_label.text == "1" and energy.text == "3", "Card and turn costs display")
	_check(attack.cost_label.get_theme_stylebox("normal").bg_color == energy.get_theme_stylebox("normal").bg_color, "Card and turn energy use the same badge")
	_check(attack.illustration.texture != null and attack.illustration.texture != _face(cards[2]).illustration.texture, "Hand uses individual card artwork")
	attack.pressed.emit()
	_check(battle.actions == [["card", 1, -1]], "Card tap sends its own slot")
	var preview: Control = attack._make_drag_preview(Vector2(24, 39))
	var preview_face: Button = preview.get_child(0)
	_check(preview_face.position == Vector2(-24, -39), "Illustrated drag preview preserves grab point")
	_check(preview_face.get_node("Illustration").texture == attack.illustration.texture, "Drag preview shows the full face")
	preview.free()

	for invalid in [-1, 1, 99]:
		battle._drag_to(Vector2.ZERO, cards[1], invalid)
	battle._drag_to(Vector2.ZERO, cards[2], 0)
	battle._drop_on_player(Vector2.ZERO, cards[1])
	battle._drag_to(Vector2.ZERO, cards[1], 0)
	battle._drop_on_player(Vector2.ZERO, cards[2])
	_check(battle.actions == [["card", 1, -1], ["drag", 1, 0], ["drag", 2, -1]], "Only valid target and self drops dispatch")

	var compact := game.duplicate(true)
	compact.targeting = true
	compact.rivals[0].forecast = "Hit: 6 HP loss"
	battle.size = Vector2(640, 620)
	battle._apply_model(compact)
	await process_frame
	var rival: Button = battle.rivals.get_child(0)
	var intent: Label = rival.find_child("Intent", true, false)
	var vital: ProgressBar = rival.find_children("*", "ProgressBar", true, false)[0]
	var matchup: Label = rival.find_child("Matchup", true, false)
	var forecast: Label = rival.find_child("DamageForecast", true, false)
	_check(intent.text == "Gain 11 Block" and intent.global_position.y < vital.global_position.y and "7 Block" in rival.tooltip_text, "Next block intent is above current HP and Block")
	_check(matchup.text == "Tide · Resists Stone −25%" and "loses one stack" in rival.tooltip_text, "Rival matchup and poison details remain visible")
	_check(forecast.text == "Hit: 6 HP loss" and rival.has_theme_stylebox_override("normal"), "Aimed damage and local target cue appear")
	_check(battle.labels.incoming.text == "End turn → 4 HP loss" and "absorbs 7" in battle.labels.incoming.tooltip_text, "Round forecast distinguishes damage and Block")
	_check(rival.get_global_rect().end.x < 640 and forecast.get_global_rect().end.y < battle.potion_row.global_position.y, "Rival panel fits the compact canvas and stays above potions")
	_check(battle.buttons.turn.get_global_rect().end.y <= 620 and battle.buttons.draw_pile.get_global_rect().end.y <= 620, "Combat controls are inside the compact canvas")
	var cancel := InputEventAction.new()
	cancel.action = "ui_cancel"
	cancel.pressed = true
	battle._unhandled_key_input(cancel)
	_check(battle.actions.back() == ["cancel", -1, -1], "Keyboard cancel clears aim through the bridge")

	var draw_button: Button = battle.buttons.draw_pile
	draw_button.grab_focus()
	draw_button.pressed.emit()
	await process_frame
	var inspected := battle.run_ui._modal_body.find_children("*", "Button", true, false)
	var inspected_art: Texture2D
	for item in inspected:
		if item is CardFace:
			inspected_art = item.illustration.texture
	_check(inspected_art == attack.illustration.texture, "Draw inspection uses the same artwork and face component as the hand")
	battle.run_ui._close_modal()
	await process_frame
	_check(draw_button.has_focus(), "Closing draw inspection restores focus")

	var pending := _snapshot(["strike", "guard"], ["brace", "strike"], 2)
	pending.enabled = false
	for card in pending.hand:
		card.enabled = false
	battle._apply_model(pending)
	var pending_card: Card = battle.hand.cards_node.get_child(0)
	_check(_face(pending_card).disabled and not battle._can_drag_to(Vector2.ZERO, pending_card, 0), "Pending turn blocks card input while cards move")
	battle._apply_model(_snapshot(["brace", "strike", "guard"], [], 1))
	await process_frame
	_check(_ids(battle.hand) == ["brace", "strike", "guard"] and _ids(battle.draw_pile) == ["_back"] and _ids(battle.discard).is_empty(), "Reshuffle reconciles cards across all zones")
	for card: Card in battle.draw_pile.cards_node.get_children():
		_check(not card.show_front and _face(card).disabled, "Draw pile never exposes a drag source")
	await _exercise_touch(battle)
	battle._apply_model({"active": false, "run_ui": {"screen": "map"}})
	_check(not battle.hand.visible and not battle.buttons.turn.visible, "Leaving battle hides native input")
	battle.queue_free()
	await process_frame

	if failures.is_empty():
		print("Combat UI smoke passed")
	else:
		for failure in failures:
			printerr(failure)
	quit(int(not failures.is_empty()))


func _exercise_touch(battle: CombatFixture) -> void:
	var game := _snapshot(["strike", "strike", "guard", "guard", "brace"], [], 3)
	game.compact = true
	battle.size = Vector2(640, 1080)
	battle._apply_model(game)
	await process_frame
	_check(not battle.hand.visible and battle.touch_cards.visible, "Phone selects the touch grid")
	var card: CardFace = battle.touch_cards.get_child(1)
	_check(card.illustration.texture != null and card.get_global_rect().end.y < battle.buttons.turn.global_position.y, "Phone card has shared art and fits above bottom controls")
	var previous_actions := battle.actions.size()
	var card_point := card.get_global_rect().get_center()
	_touch_mouse(battle, card_point, true)
	battle._show_held_preview()
	_check(battle.card_preview.visible and battle.preview_face.illustration.texture == card.illustration.texture, "Long press previews the actual card")
	_touch_mouse(battle, card_point, false)
	_check(previous_actions == battle.actions.size(), "Inspecting a card does not play it")
	battle._close_preview()
	_touch_mouse(battle, card_point, true)
	_touch_mouse(battle, card_point, false)
	_check(battle.actions.back() == ["card", 1, -1], "A subsequent tap plays the same hand slot")

	var companion_point: Vector2 = battle.buttons.companion.get_global_rect().get_center()
	_touch_mouse(battle, companion_point, true)
	battle._show_held_preview()
	_check("Gain 2 Block." in battle.preview_text.text and not battle.preview_face.visible, "Long press describes the companion")
	_touch_mouse(battle, companion_point, false)
	battle._close_preview()

	battle.run_ui.inspect("Draw pile", game.inspections.draw)
	await process_frame
	_touch_mouse(battle, card_point, true)
	_check(battle.held_index == -1, "Pile modal owns touch input above the battle")
	battle.run_ui._close_modal()


func _touch_mouse(battle: CombatFixture, position: Vector2, pressed: bool) -> void:
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.position = position
	event.pressed = pressed
	battle._input(event)


func _check(passed: bool, message: String) -> void:
	if not passed:
		failures.append(message)


func _face(card: Card) -> CardFace:
	return card.get_node("FrontFace/TextureRect").get_child(0)


func _ids(zone: CardContainer) -> Array:
	return zone.cards_node.get_children().map(func(card: Card) -> String: return card.card_info.id)


func _snapshot(hand: Array, discard: Array, draw: int) -> Dictionary:
	var hand_cards: Array = []
	var discard_cards: Array = []
	for index in hand.size():
		hand_cards.append(_make_card(hand[index], index))
	for index in discard.size():
		discard_cards.append(_make_card(discard[index], index))
	return {
		"active": true, "enabled": true, "targeting": false, "reducedMotion": true,
		"round": 1, "energy": 3, "title": "Combat fixture",
		"companion": true, "companionAnimal": "hare", "companionName": "Pip",
		"companionMove": {"name": "Moonbound Kick", "detail": "Deal 4 damage. Gain 2 Block.", "used": false, "selected": false},
		"potions": [{"name": "Potion", "text": "Restore HP."}],
		"player": {"name": "Hudson", "animal": "hudson", "hp": 37, "maxHp": 45, "block": 7, "skin": null},
		"incoming": {"incoming": 11, "blocked": 7, "hpLoss": 4},
		"rivals": [
			{"index": 0, "name": "Ratchet", "animal": "raccoon", "hp": 12, "maxHp": 12, "block": 7, "skin": null,
				"intentType": "guard", "intent": "Gain 11 Block", "element": "Tide", "attackerElement": "Stone", "multiplier": 0.75,
				"statuses": [{"key": "poison", "label": "3 Poison", "detail": "Acts and loses one stack."}]},
			{"index": 1, "name": "Ironhide", "animal": "badger", "hp": 0, "maxHp": 12, "block": 0,
				"skin": null, "intentType": "", "intent": "Defeated"},
			{"index": 2, "name": "Glasswing", "animal": "magpie", "hp": 20, "maxHp": 24, "block": 0,
				"skin": null, "intentType": "teamAttack", "intent": "Hits both players for 15 and applies Frail"},
		],
		"inspections": {"draw": [_make_card("strike", 0)], "discard": [_make_card("brace", 0)]},
		"run_ui": {"screen": "combat"},
		"hand": hand_cards, "discard": discard_cards, "draw": draw,
	}


func _make_card(id: String, index: int) -> Dictionary:
	var attack := id == "strike"
	return {
		"id": id, "index": index, "name": "Claw Strike" if attack else "Hold Fast", "cost": 1,
		"text": "Deal 6 damage." if attack else "Gain 8 Block.", "rarity": "Common",
		"type": "attack" if attack else "skill", "enabled": true, "requiresTarget": attack,
	}
